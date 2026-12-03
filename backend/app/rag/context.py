"""Turn retrieved hits into a bounded, de-duplicated, citable context block."""

from __future__ import annotations

from dataclasses import dataclass

from app import config
from app.rag.vector_store import Hit


@dataclass
class Source:
    citation_number: int
    category: str
    filename: str
    score: float
    text: str


def remove_duplicates(hits: list[Hit]) -> list[Hit]:
    """Drop empty hits and overlapping duplicates (chunk overlap repeats text), keeping order."""
    kept: list[Hit] = []
    for hit in hits:
        text = hit.text.strip()
        if text and not any(text[: config.DUPLICATE_PROBE_CHARS] in kept_hit.text for kept_hit in kept):
            kept.append(hit)
    return kept


def select_hits(hits: list[Hit], *, max_chars: int) -> list[Hit]:
    """Hits arrive best-first. Drop duplicates and stop at the context budget."""
    kept: list[Hit] = []
    used_chars = 0
    for hit in remove_duplicates(hits):
        length = len(hit.text.strip())
        if kept and used_chars + length > max_chars:
            break
        kept.append(hit)
        used_chars += length
    return kept


def build_sources(hits: list[Hit]) -> list[Source]:
    return [
        Source(number, hit.category, hit.filename, round(hit.score, 4), hit.text.strip())
        for number, hit in enumerate(hits, 1)
    ]


def format_sources(sources: list[Source]) -> str:
    if not sources:
        return config.NO_CONTEXT_TEXT
    return "\n\n---\n\n".join(
        f"[{source.citation_number}] Source: {source.category} — {source.filename}\n{source.text}" for source in sources
    )
