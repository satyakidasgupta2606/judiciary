"""Audio transcription (OpenAI Whisper) for recorded court proceedings."""

from __future__ import annotations

import io

from openai import AsyncOpenAI

from app import config
from app.core.errors import AppError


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
            raise AppError(502, "transcription_failed", "Transcription failed. Please try again.") from error
        return result.text


def get_base_content_type(content_type: str | None) -> str:
    return (content_type or "").split(";", 1)[0].strip().lower()
