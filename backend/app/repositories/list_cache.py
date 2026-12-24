"""A short-lived, per-process copy of a small master list (judges, advocates).

The Court Room checks who a signed-in person is on almost every request, by email, against
the whole Judges and Advocates lists. Reading those collections each time costs one Firestore
read per document per request, which used up the free daily quota. The copy is kept for
`config.MASTER_LIST_CACHE_SECONDS` and dropped at once when this process changes the list.
"""

from __future__ import annotations

import copy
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
    return copy.deepcopy(entry.records)  # copies: callers may change them


def put_cached(db: Any, collection: str, records: list[dict[str, Any]], *, seconds: float | None = None) -> None:
    expires_at = time.monotonic() + (config.MASTER_LIST_CACHE_SECONDS if seconds is None else seconds)
    _ENTRIES[(id(db), collection)] = _Entry(db, expires_at, copy.deepcopy(records))


def drop_cached(db: Any, collection: str) -> None:
    _ENTRIES.pop((id(db), collection), None)


# One document, kept for a short while: a hearing (by its id and by its join link) and its case.
# Every request on the hearing page, and the words sent about once a second while someone
# dictates, would otherwise read both from Firestore each time.


@dataclass
class _DocEntry:
    db: Any
    expires_at: float
    record: dict[str, Any] | None


_DOCS: dict[tuple[int, str, str], _DocEntry] = {}


def get_cached_doc(db: Any, collection: str, key: str) -> tuple[bool, dict[str, Any] | None]:
    """(found, a copy of the record: None if it was absent) for `key` in `collection`."""
    entry = _DOCS.get((id(db), collection, key))
    if entry is None or entry.db is not db or entry.expires_at <= time.monotonic():
        return False, None
    return True, copy.deepcopy(entry.record)


def put_cached_doc(db: Any, collection: str, key: str, record: dict[str, Any] | None) -> None:
    expires_at = time.monotonic() + config.DOC_CACHE_SECONDS
    _DOCS[(id(db), collection, key)] = _DocEntry(db, expires_at, copy.deepcopy(record))


def drop_cached_docs(db: Any, collection: str) -> None:
    """Forget every kept record of `collection` (after this process changes one of them)."""
    for found in [found for found in _DOCS if found[0] == id(db) and found[1] == collection]:
        _DOCS.pop(found, None)
