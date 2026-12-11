"""Gemini 3.5 Transcribe: a recording to text (Documents -> Transcribe recording) and live
dictation (Court Room -> Dictate with Gemini live). Which model is used is the enabled
Transcribe / Live Transcribe model in the master; nothing here picks a model."""

from __future__ import annotations

import contextlib
import io
import logging
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Any, Literal, Protocol

from app import config
from app.core.errors import AppError
from app.llm.errors import describe_model_error
from app.llm.models import ModelSpec
from app.llm.output import Usage, estimate_tokens

logger = logging.getLogger(__name__)

SPEECH_WORDS_PER_SECOND = 2.5  # ~150 words a minute: only to estimate audio length with no usage


@dataclass(frozen=True)
class FileTranscript:
    text: str
    usage: Usage


@dataclass(frozen=True)
class LiveEvent:
    """interim: words still being recognised (replaced by the next interim or final);
    final: a finished stretch of speech; usage: tokens the provider reported so far."""

    kind: Literal["interim", "final", "usage"]
    text: str = ""
    usage: Usage = field(default_factory=Usage)


class LiveSession(Protocol):
    async def send_audio(self, pcm: bytes) -> None: ...
    async def end_audio(self) -> None: ...
    def events(self) -> AsyncIterator[LiveEvent]: ...


class SpeechProvider(Protocol):
    async def transcribe_file(
        self, spec: ModelSpec, audio: bytes, content_type: str, *, vocabulary: list[str], has_speakers: bool
    ) -> FileTranscript: ...

    def open_live(
        self, spec: ModelSpec, *, vocabulary: list[str]
    ) -> contextlib.AbstractAsyncContextManager[LiveSession]: ...


def estimate_audio_usage(text: str) -> Usage:
    """When the provider reports no usage: audio length from the words spoken."""
    seconds = len(text.split()) / SPEECH_WORDS_PER_SECOND
    return Usage(round(seconds * config.AUDIO_TOKENS_PER_SECOND), estimate_tokens(text) if text else 0, True)


def format_speakers(text: str, words: list[dict[str, Any]]) -> str:
    """The transcript as 'Speaker 1: ...' paragraphs, one per change of speaker. `words` are
    the word annotations (text, speaker like 'spk_1', and start_index into `text` when given)."""
    runs: list[tuple[str, list[dict[str, Any]]]] = []
    for word in words:
        speaker = str(word.get("speaker") or "")
        if runs and runs[-1][0] == speaker:
            runs[-1][1].append(word)
        else:
            runs.append((speaker, [word]))
    if not runs:
        return text
    numbers: dict[str, int] = {}
    paragraphs = []
    for index, (speaker, run) in enumerate(runs):
        start = run[0].get("start_index")
        following = runs[index + 1][1][0].get("start_index") if index + 1 < len(runs) else len(text)
        if isinstance(start, int) and isinstance(following, int) and text:
            spoken = text[start:following].strip()
        else:
            spoken = " ".join(str(word.get("text") or "").strip() for word in run).strip()
        if not spoken:
            continue
        number = numbers.setdefault(speaker, len(numbers) + 1)
        paragraphs.append(f"{config.TRANSCRIBE_SPEAKER_LABEL.format(number=number)}: {spoken}")
    return "\n\n".join(paragraphs) or text


def _as_dict(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return value
    dump = getattr(value, "model_dump", None)
    return dict(dump()) if callable(dump) else {}


def collect_words(interaction: Any) -> list[dict[str, Any]]:
    """Word annotations from an Interaction: steps -> content -> annotations (type word_info)."""
    words = []
    for step in getattr(interaction, "steps", None) or []:
        for content in getattr(step, "content", None) or []:
            for annotation in getattr(content, "annotations", None) or []:
                item = _as_dict(annotation)
                if item.get("type") == "word_info":
                    words.append(item)
    return words


def _file_usage(interaction: Any, text: str) -> Usage:
    usage = getattr(interaction, "usage", None)
    input_tokens = getattr(usage, "total_input_tokens", None)
    output_tokens = getattr(usage, "total_output_tokens", None)
    thought_tokens = getattr(usage, "total_thought_tokens", None)  # billed as output, reported apart
    if isinstance(input_tokens, int) and input_tokens > 0:
        return Usage(input_tokens, int(output_tokens or 0) + int(thought_tokens or 0), False)
    return estimate_audio_usage(text)


class _GeminiLiveSession:
    def __init__(self, session: Any) -> None:
        self._session = session

    async def send_audio(self, pcm: bytes) -> None:
        from google.genai import types

        await self._session.send_realtime_input(
            audio=types.Blob(data=pcm, mime_type=f"audio/pcm;rate={config.LIVE_DICTATION_SAMPLE_RATE}")
        )

    async def end_audio(self) -> None:
        await self._session.send_realtime_input(audio_stream_end=True)

    async def events(self) -> AsyncIterator[LiveEvent]:
        while True:  # receive() ends at each turn; the session goes on until it is closed
            async for message in self._session.receive():
                content = getattr(message, "server_content", None)
                interim = getattr(getattr(content, "interim_input_transcription", None), "text", None)
                final = getattr(getattr(content, "input_transcription", None), "text", None)
                if interim:
                    yield LiveEvent("interim", interim)
                if final:
                    yield LiveEvent("final", final)
                meta = getattr(message, "usage_metadata", None)
                prompt = getattr(meta, "prompt_token_count", None)
                if isinstance(prompt, int) and prompt > 0:
                    response = getattr(meta, "response_token_count", None)
                    thoughts = getattr(meta, "thoughts_token_count", None)  # billed as output
                    yield LiveEvent("usage", usage=Usage(prompt, int(response or 0) + int(thoughts or 0), False))


class GeminiSpeech:
    """One google-genai client per process (API key from GOOGLE_API_KEY)."""

    def __init__(self) -> None:
        self._client: Any = None

    def _get_client(self) -> Any:
        if not config.GOOGLE_API_KEY:
            raise AppError(503, "transcription_not_configured", "GOOGLE_API_KEY is not configured on the server.")
        if self._client is None:
            from google import genai

            self._client = genai.Client(
                api_key=config.GOOGLE_API_KEY,
                http_options={
                    "api_version": config.GEMINI_SPEECH_API_VERSION,
                    "timeout": int(config.TRANSCRIPTION_TIMEOUT_SECONDS * 1000),
                },
            )
        return self._client

    async def transcribe_file(
        self, spec: ModelSpec, audio: bytes, content_type: str, *, vocabulary: list[str], has_speakers: bool
    ) -> FileTranscript:
        client = self._get_client()
        transcription: dict[str, Any] = {"language_codes": list(config.TRANSCRIBE_LANGUAGE_CODES)}
        if has_speakers:  # speaker labels can't be combined with custom vocabulary
            transcription["mode"] = {"type": "verbatim", "diarization_mode": "speaker"}
        elif vocabulary:
            transcription["custom_vocabulary"] = vocabulary
        uploaded = None
        try:
            uploaded = await client.aio.files.upload(
                file=io.BytesIO(audio), config={"mime_type": content_type, "display_name": "hearing recording"}
            )
            interaction = await client.aio.interactions.create(
                model=spec.model,
                input=[{"type": "audio", "uri": uploaded.uri, "mime_type": uploaded.mime_type or content_type}],
                generation_config={"transcription_config": transcription},
            )
        except AppError:
            raise
        except Exception as error:
            logger.warning("Gemini transcription failed", exc_info=True)
            raise AppError(502, *describe_model_error(error, spec.label, spec.provider)) from error
        finally:
            if uploaded is not None:
                with contextlib.suppress(Exception):  # the Files API deletes it after 48 hours anyway
                    await client.aio.files.delete(name=uploaded.name)
        text = str(getattr(interaction, "output_text", "") or "").strip()
        if has_speakers:
            text = format_speakers(text, collect_words(interaction))
        return FileTranscript(text, _file_usage(interaction, text))

    @contextlib.asynccontextmanager
    async def open_live(self, spec: ModelSpec, *, vocabulary: list[str]) -> AsyncIterator[LiveSession]:
        from google.genai import types

        live_config = types.LiveConnectConfig(
            response_modalities=["TEXT"],
            input_audio_transcription=types.AudioTranscriptionConfig(
                language_codes=list(config.TRANSCRIBE_LANGUAGE_CODES),
                custom_vocabulary=vocabulary or None,
            ),
        )
        async with self._get_client().aio.live.connect(model=spec.model, config=live_config) as session:
            yield _GeminiLiveSession(session)
