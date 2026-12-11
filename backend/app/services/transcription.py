"""Audio transcription for recorded court proceedings: the Transcribe model enabled in the
master (Gemini 3.5 Transcribe, charged to the user), else OpenAI Whisper (not charged)."""

from __future__ import annotations

import io
import time
from typing import TYPE_CHECKING

from openai import AsyncOpenAI

from app import config
from app.core.errors import AppError
from app.domain.vocabulary import build_case_vocabulary
from app.llm.errors import describe_model_error
from app.repositories.models import ModelRepository
from app.schemas.documents import TranscriptionRead
from app.services.billing import BillingService

if TYPE_CHECKING:
    from app.deps import CaseContext, User
    from app.infra.container import Services

WHISPER_LABEL = "OpenAI Whisper"


class WhisperTranscriber:
    """One AsyncOpenAI client per process, with an explicit timeout."""

    def __init__(self) -> None:
        self._client: AsyncOpenAI | None = None

    def _get_client(self) -> AsyncOpenAI:
        key = config.OPENAI_API_KEY
        if not key:
            raise AppError(503, "transcription_not_configured", "OPENAI_API_KEY is not configured on the server.")
        if self._client is None:
            self._client = AsyncOpenAI(
                api_key=key,
                timeout=config.TRANSCRIPTION_TIMEOUT_SECONDS,
                max_retries=config.LLM_MAX_RETRIES,
            )
        return self._client

    async def __call__(self, audio: bytes, filename: str, content_type: str) -> str:
        buffer = io.BytesIO(audio)
        fallback = filename.rsplit(".", 1)[-1].lower() if "." in filename else "wav"
        buffer.name = f"recording.{config.AUDIO_EXTENSIONS.get(content_type, fallback)}"
        try:
            result = await self._get_client().audio.transcriptions.create(model=config.TRANSCRIPTION_MODEL, file=buffer)
        except AppError:
            raise
        except Exception as error:
            raise AppError(502, *describe_model_error(error, WHISPER_LABEL, "openai")) from error
        return result.text


async def transcribe_recording(
    services: Services,
    case: CaseContext,
    user: User,
    audio: bytes,
    filename: str,
    content_type: str,
    *,
    has_speakers: bool,
) -> TranscriptionRead:
    """The recording as text. With a Transcribe model enabled: 'Speaker 1: ...' paragraphs when
    `has_speakers`, otherwise plain text with the case's names as vocabulary (the two can't be
    combined); charged to the user. Without one: Whisper, plain text, not charged."""
    spec = await ModelRepository(services.db).get_single_enabled_spec("transcribe")
    if spec is None:
        text = await services.transcriber(audio, filename, content_type)
        return TranscriptionRead(text=text, model_label=WHISPER_LABEL, has_speakers=False)
    billing = BillingService(services, user.id)
    await billing.ensure_can_spend()
    vocabulary = [] if has_speakers else build_case_vocabulary(case.record)
    started = time.monotonic()
    result = await services.speech.transcribe_file(
        spec, audio, content_type, vocabulary=vocabulary, has_speakers=has_speakers
    )
    await billing.charge(
        model_id=spec.id,
        model_label=spec.label,
        kind="transcription",
        usage=result.usage,
        duration_seconds=time.monotonic() - started,
    )
    return TranscriptionRead(text=result.text, model_label=spec.label, has_speakers=has_speakers)


def get_base_content_type(content_type: str | None) -> str:
    return (content_type or "").split(";", 1)[0].strip().lower()
