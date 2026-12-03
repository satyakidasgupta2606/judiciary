"""Shared response shapes."""

from __future__ import annotations

from typing import Generic, TypeVar

from pydantic import BaseModel, ConfigDict

T = TypeVar("T")


class ReadModel(BaseModel):
    """Base for response bodies: fields with defaults are still always sent, so the
    OpenAPI schema marks them required and the generated TS types are not optional."""

    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


class Page(ReadModel, Generic[T]):
    items: list[T]
    next_cursor: str | None = None  # None = last page


class ErrorBody(ReadModel):
    code: str
    message: str
    details: dict[str, object] | list[object] | None = None
    request_id: str | None = None
