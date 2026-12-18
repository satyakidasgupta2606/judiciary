"""A short-lived, per-process copy of a small master list (judges, advocates).

The Court Room checks who a signed-in person is on almost every request, by email, against
the whole Judges and Advocates lists. Reading those collections each time costs one Firestore
read per document per request, which used up the free daily quota. The copy is kept for
`config.MASTER_LIST_CACHE_SECONDS` and dropped at once when this process changes the list.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Any

from app import config


@dataclass
class _Entry:
    db: Any
    expires_at: float
    records: list[dict[str, Any]]


_ENTRIES: dict[tuple[int, str], _Entry] = {}


def get_cached(db: Any, collection: str) -> list[dict[str, Any]] | None:
    entry = _ENTRIES.get((id(db), collection))
    if entry is None or entry.db is not db or entry.expires_at <= time.monotonic():
        return None
    return [dict(record) for record in entry.records]  # copies: callers may change them


def put_cached(db: Any, collection: str, records: list[dict[str, Any]]) -> None:
    expires_at = time.monotonic() + config.MASTER_LIST_CACHE_SECONDS
    _ENTRIES[(id(db), collection)] = _Entry(db, expires_at, [dict(record) for record in records])


def drop_cached(db: Any, collection: str) -> None:
    _ENTRIES.pop((id(db), collection), None)
