"""Shared Firestore helpers."""

from __future__ import annotations

import base64
from datetime import UTC, datetime
from typing import Any

from google.cloud.firestore import AsyncClient
from google.cloud.firestore_v1 import FieldFilter

from app.core.errors import AppError


def get_utc_now() -> str:
    """Current time as ISO 8601 UTC with a 'Z' suffix (§0.2.2), e.g. 2026-11-26T16:02:11.123Z."""
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def build_eq_filter(field: str, value: Any) -> FieldFilter:
    return FieldFilter(field, "==", value)


def encode_cursor(value: str) -> str:
    return base64.urlsafe_b64encode(value.encode("utf-8")).decode("ascii")


def decode_cursor(cursor: str | None) -> str | None:
    if not cursor:
        return None
    try:
        return base64.urlsafe_b64decode(cursor.encode("ascii")).decode("utf-8")
    except Exception as error:
        raise AppError(422, "invalid_cursor", "The page cursor is invalid.") from error


class Repository:
    def __init__(self, db: AsyncClient) -> None:
        self.db = db
