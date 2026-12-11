"""Court Room -> Dictate with Gemini live: the browser streams 16 kHz PCM over a WebSocket to
this server, which forwards it to the enabled Live Transcribe model and sends the words back as
they are recognised. Going through the server keeps the API key here and meters the audio it
really received. Charged to the Lead Judge, like the hearing's AI.

Protocol (JSON text frames unless noted):
  browser -> {"authorization": "Bearer <id token>"}   first message
  server  -> {"type": "ready", "model_label": ...}
  browser -> binary frames of 16-bit mono PCM ... then {"type": "stop"}
  server  -> {"type": "interim", "text"} / {"type": "final", "text"} as words come
  server  -> {"type": "done", "seconds": ...} or {"type": "error", "code", "message"}, then closes
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool

from app import config
from app.core.errors import AppError
from app.deps import read_bearer, to_signed_in_user
from app.infra.container import Services
from app.llm.errors import describe_model_error
from app.llm.models import ModelSpec
from app.llm.output import Usage, estimate_tokens
from app.repositories.models import ModelRepository
from app.services.billing import BillingService
from app.services.court_room import CourtRoomService
from app.services.speech import LiveSession

logger = logging.getLogger(__name__)


@dataclass
class _Tally:
    audio_bytes: int = 0
    finals: list[str] = field(default_factory=list)
    reported: Usage | None = None  # what the provider reported, summed over sessions
    is_client_gone: bool = False

    @property
    def seconds(self) -> float:
        return self.audio_bytes / config.LIVE_DICTATION_BYTES_PER_SECOND

    def to_usage(self) -> Usage:
        if self.reported is not None:
            return self.reported
        text = " ".join(self.finals)
        return Usage(round(self.seconds * config.AUDIO_TOKENS_PER_SECOND), estimate_tokens(text) if text else 0, True)


class LiveDictation:
    def __init__(self, services: Services, websocket: WebSocket, token: str) -> None:
        self.services = services
        self.websocket = websocket
        self.token = token
        self.tally = _Tally()

    async def _send(self, message: dict[str, Any]) -> None:
        if self.tally.is_client_gone:
            return
        try:
            await self.websocket.send_json(message)
        except Exception:  # the browser left; finish metering quietly
            self.tally.is_client_gone = True

    async def _sign_in(self) -> tuple[ModelSpec, BillingService, list[str]]:
        try:
            first = await asyncio.wait_for(
                self.websocket.receive_json(), timeout=config.LIVE_DICTATION_AUTH_TIMEOUT_SECONDS
            )
        except (TimeoutError, ValueError, KeyError) as error:
            raise AppError(401, "unauthorized", "Sign in to continue.") from error
        credentials = read_bearer(str(first.get("authorization", "")) if isinstance(first, dict) else "")
        user = await run_in_threadpool(to_signed_in_user, self.services, credentials)
        lead_user_id, vocabulary = await CourtRoomService(self.services).dictation_setup(self.token, user)
        spec = await ModelRepository(self.services.db).get_single_enabled_spec("live_transcribe")
        if spec is None:
            raise AppError(409, "live_dictation_off", "Gemini live dictation is switched off. Use the browser's.")
        billing = BillingService(self.services, lead_user_id)
        await billing.ensure_can_spend()
        self.services.llm_rate_limiter.check(lead_user_id)
        return spec, billing, vocabulary

    async def run(self) -> None:
        await self.websocket.accept()
        started = time.monotonic()
        billing: BillingService | None = None
        spec: ModelSpec | None = None
        try:
            spec, billing, vocabulary = await self._sign_in()
            await self._send({"type": "ready", "model_label": spec.label})
            is_stopped = False
            while not is_stopped and self.tally.audio_bytes < config.LIVE_DICTATION_MAX_SECONDS * (
                config.LIVE_DICTATION_BYTES_PER_SECOND
            ):
                # Google ends a live session at 10 minutes: a long dictation runs in several.
                async with self.services.speech.open_live(spec, vocabulary=vocabulary) as live:
                    is_stopped = await self._stream_one_session(live)
            await self._send({"type": "done", "seconds": round(self.tally.seconds, 1)})
        except AppError as error:
            detail: dict[str, Any] = error.detail if isinstance(error.detail, dict) else {}
            await self._send({"type": "error", "code": detail.get("code"), "message": detail.get("message")})
        except WebSocketDisconnect:
            self.tally.is_client_gone = True
        except Exception as error:
            logger.warning("Live dictation failed", exc_info=True)
            code, message = (
                describe_model_error(error, spec.label, spec.provider)
                if spec is not None
                else ("dictation_failed", "Dictation stopped. Try again.")
            )
            await self._send({"type": "error", "code": code, "message": message})
        finally:
            if billing is not None and spec is not None and self.tally.audio_bytes:
                await billing.charge(
                    model_id=spec.id,
                    model_label=spec.label,
                    kind="live_dictation",
                    usage=self.tally.to_usage(),
                    duration_seconds=time.monotonic() - started,
                )
            if not self.tally.is_client_gone:
                with contextlib.suppress(Exception):
                    await self.websocket.close()

    async def _stream_one_session(self, live: LiveSession) -> bool:
        """Forwards audio until Stop, the browser leaving, or this session's time is up.
        True when the dictation is over (not just this session)."""
        # Audio sent since the last finished words: after Stop, wait for the words it holds
        # (they may still be on their way), but only so long.
        frames = {"sent": 0, "at_last_final": 0}
        is_finished = asyncio.Event()

        async def forward_words() -> None:
            async for event in live.events():
                if event.kind == "interim":
                    await self._send({"type": "interim", "text": event.text})
                elif event.kind == "final":
                    self.tally.finals.append(event.text)
                    frames["at_last_final"] = frames["sent"]
                    is_finished.set()
                    await self._send({"type": "final", "text": event.text})
                else:
                    self.tally.reported = event.usage + (self.tally.reported or Usage())

        words = asyncio.create_task(forward_words())
        session_bytes = 0
        session_limit = config.LIVE_SESSION_MAX_SECONDS * config.LIVE_DICTATION_BYTES_PER_SECOND
        total_limit = config.LIVE_DICTATION_MAX_SECONDS * config.LIVE_DICTATION_BYTES_PER_SECOND
        is_over = False
        try:
            while True:
                if words.done():  # the provider closed the session: surface its error
                    words.result()
                    break
                message = await self.websocket.receive()
                if message["type"] == "websocket.disconnect":
                    self.tally.is_client_gone = is_over = True
                    break
                audio = message.get("bytes")
                if audio:
                    if len(audio) > config.LIVE_DICTATION_FRAME_MAX_BYTES:
                        raise AppError(413, "audio_frame_too_large", "The audio came in too large a piece.")
                    await live.send_audio(audio)
                    frames["sent"] += 1
                    session_bytes += len(audio)
                    self.tally.audio_bytes += len(audio)
                    if self.tally.audio_bytes >= total_limit:
                        is_over = True
                        break
                    if session_bytes >= session_limit:
                        break
                elif message.get("text") and json.loads(message["text"]).get("type") == "stop":
                    is_over = True
                    break
            is_finished.clear()
            await live.end_audio()
            if frames["sent"] > frames["at_last_final"] and not self.tally.is_client_gone:
                with contextlib.suppress(TimeoutError):
                    await asyncio.wait_for(is_finished.wait(), timeout=config.LIVE_DICTATION_FINISH_TIMEOUT_SECONDS)
        finally:
            words.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await words
        return is_over
