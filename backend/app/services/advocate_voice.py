"""The AI advocate's voice: Gemini Live (the enabled Live Voice model, e.g. gemini-live-1) reads an
AI argument or AI answer aloud, a few sentences at a time as the text is written, and the audio is
pushed to everyone in the hearing ({"type": "voice", ...} events), who hear it at once.

Reading runs in the background, so the AI's text is saved and shown without waiting for the
voice. The audio is charged to the Lead Judge (kind "live_voice") and, for an argument, kept as its
recording (a WAV file)."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import io
import logging
import re
import time
import wave
from collections.abc import Awaitable, Callable
from typing import Any

from app import config
from app.llm.errors import describe_model_error
from app.llm.models import ModelSpec
from app.llm.output import Usage
from app.services.billing import BillingService
from app.services.hearing_events import hearing_hub
from app.services.speech import SpeechProvider

logger = logging.getLogger(__name__)

_CITATION = re.compile(r"\s*\[\d+(?:\s*[,–-]\s*\d+)*\]")  # [1], [2, 14], [23–26]: not read aloud
_SENTENCE_END = re.compile(r"[.?!:;](?:[\"'’”)\]]*)\s+|\n+")
_RUNNING: set[asyncio.Task[None]] = set()  # kept so they aren't garbage-collected mid-speech


def to_spoken_text(text: str) -> str:
    """What is read aloud: the text without its citation numbers."""
    return re.sub(r"[ \t]{2,}", " ", _CITATION.sub("", text)).strip()


def split_ready(text: str, start: int, min_chars: int) -> int:
    """Where the next piece to read ends: the last sentence end in text[start:] once at least
    `min_chars` are there; `start` (nothing ready) otherwise."""
    if len(text) - start < min_chars:
        return start
    ends = [match.end() for match in _SENTENCE_END.finditer(text, start) if match.end() - start >= min_chars]
    return ends[-1] if ends else start


def to_wav(pcm: bytes) -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(config.LIVE_VOICE_SAMPLE_RATE)
        file.writeframes(pcm)
    return buffer.getvalue()


class VoiceReader:
    """Reads one AI argument or answer aloud for `name`. Call feed() with the text so far as it
    is written, then finish() with the whole text (or cancel())."""

    def __init__(
        self,
        speech: SpeechProvider,
        spec: ModelSpec,
        billing: BillingService,
        *,
        hearing_id: str,
        voice_id: str,
        name: str,
        side: str,
        role: str,
        voice_name: str | None = None,
        on_audio: Callable[[bytes], Awaitable[None]] | None = None,
    ) -> None:
        self.speech = speech
        self.voice_name = voice_name  # the advocate's preset (Master -> Advocates); None: the default
        self.spec = spec
        self.billing = billing
        self.hearing_id = hearing_id
        self.voice_id = voice_id
        self.name = name
        self.side = side
        self.role = role
        self.on_audio = on_audio
        self._queue: asyncio.Queue[str | None] = asyncio.Queue()
        self._read_up_to = 0
        self._is_closed = False
        self._is_text_saved = asyncio.Event()  # on_audio waits for it: the text is saved first
        self.task: asyncio.Task[None] = asyncio.create_task(self._run())
        _RUNNING.add(self.task)
        self.task.add_done_callback(_RUNNING.discard)

    def feed(self, text: str) -> None:
        """The text so far: whole sentences not yet read are queued to be read."""
        if self._is_closed:
            return
        end = split_ready(text, self._read_up_to, config.LIVE_VOICE_CHUNK_MIN_CHARS)
        if end > self._read_up_to:
            self._queue.put_nowait(text[self._read_up_to : end])
            self._read_up_to = end

    def finish(self, text: str) -> None:
        """The whole text: what is left is read, then the voice ends."""
        if self._is_closed:
            return
        if text[self._read_up_to :].strip():
            self._queue.put_nowait(text[self._read_up_to :])
        self._read_up_to = len(text)
        self._close()

    def text_saved(self) -> None:
        """The AI's text is saved: its recording can be attached to it now."""
        self._is_text_saved.set()

    def cancel(self) -> None:
        """The text failed: stop after what is already queued."""
        self._close()

    def _close(self) -> None:
        self._is_closed = True
        self._queue.put_nowait(None)

    def _publish(self, **fields: Any) -> None:
        hearing_hub.publish(
            self.hearing_id,
            {"type": "voice", "voice_id": self.voice_id, "name": self.name, "side": self.side, **fields},
        )

    async def _run(self) -> None:
        started = time.monotonic()
        usage: Usage | None = None
        audio = bytearray()
        pending = bytearray()
        seq = 0
        max_bytes = config.LIVE_VOICE_MAX_SECONDS * config.LIVE_VOICE_BYTES_PER_SECOND

        def push(final: bool = False) -> None:
            nonlocal seq
            if not pending:
                return
            if not final and len(pending) < config.LIVE_VOICE_PUSH_BYTES:
                return
            self._publish(
                status="audio",
                seq=seq,
                rate=config.LIVE_VOICE_SAMPLE_RATE,
                audio=base64.b64encode(bytes(pending)).decode("ascii"),
            )
            seq += 1
            pending.clear()

        self._publish(status="started", model_label=self.spec.label)
        try:
            instruction = config.LIVE_VOICE_INSTRUCTION.format(name=self.name, role=self.role)
            async with self.speech.open_voice(
                self.spec, instruction=instruction, voice_name=self.voice_name
            ) as session:
                while (text := await self._queue.get()) is not None:
                    spoken = to_spoken_text(text)
                    if not spoken or len(audio) >= max_bytes:
                        continue
                    async for piece in session.speak(spoken):
                        if piece.usage is not None:
                            usage = piece.usage + (usage or Usage())
                        if piece.audio:
                            audio.extend(piece.audio)
                            pending.extend(piece.audio)
                            push()
                    push(final=True)
            self._publish(status="ended", seconds=round(len(audio) / config.LIVE_VOICE_BYTES_PER_SECOND, 1))
        except Exception as error:
            logger.warning("The AI advocate's voice failed", exc_info=True)
            push(final=True)
            _, message = describe_model_error(error, self.spec.label, self.spec.provider)
            self._publish(status="failed", message=message)
        finally:
            await self._charge(usage, audio, time.monotonic() - started)
        if audio and self.on_audio is not None:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(self._is_text_saved.wait(), timeout=config.LIVE_VOICE_SAVE_WAIT_SECONDS)
            try:
                await self.on_audio(to_wav(bytes(audio)))
            except Exception:
                logger.warning("Couldn't keep the AI advocate's recording", exc_info=True)

    async def _charge(self, usage: Usage | None, audio: bytearray, seconds: float) -> None:
        if usage is None and audio:  # no usage reported: estimate from the audio's length
            spoken_seconds = len(audio) / config.LIVE_VOICE_BYTES_PER_SECOND
            tokens = round(spoken_seconds * config.AUDIO_TOKENS_PER_SECOND)
            usage = Usage(0, tokens, True, output_audio_tokens=tokens)
        try:
            await self.billing.charge(
                model_id=self.spec.id,
                model_label=self.spec.label,
                kind="live_voice",
                usage=usage,
                duration_seconds=seconds,
            )
        except Exception:
            logger.warning("Couldn't charge the AI advocate's voice", exc_info=True)


async def wait_for_voices() -> None:
    """Until every voice being read has ended (tests; the server never waits)."""
    while _RUNNING:
        await asyncio.gather(*list(_RUNNING), return_exceptions=True)
