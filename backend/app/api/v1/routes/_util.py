"""Small helpers shared by the routers."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Annotated, Any
from urllib.parse import quote

from fastapi import Header
from fastapi.responses import Response, StreamingResponse

from app import config
from app.schemas.jobs import JobRead

IdempotencyKey = Annotated[
    str | None,
    Header(
        alias="Idempotency-Key", max_length=config.IDEMPOTENCY_KEY_MAX_CHARS, pattern=config.IDEMPOTENCY_KEY_PATTERN
    ),
]


def to_job_read(record: dict[str, Any]) -> JobRead:
    return JobRead.model_validate(record)


def _build_download_headers(filename: str) -> dict[str, str]:
    ascii_name = filename.encode("ascii", "ignore").decode().replace('"', "") or "download"
    return {
        "Content-Disposition": f"attachment; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}",
        "Cache-Control": "private, no-store",
    }


def build_file_response(data: bytes, filename: str, media_type: str) -> Response:
    """Small generated files (PDF exports)."""
    return Response(content=data, media_type=media_type, headers=_build_download_headers(filename))


def build_streaming_file_response(stream: AsyncIterator[bytes], filename: str, media_type: str) -> StreamingResponse:
    """Stored documents: streamed from disk, never held whole in memory (§12.3.5)."""
    return StreamingResponse(stream, media_type=media_type, headers=_build_download_headers(filename))
