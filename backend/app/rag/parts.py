"""Splitting a long text into parts at paragraph breaks (summaries, whole documents sent in groups)."""

from __future__ import annotations


def split_into_parts(text: str, part_chars: int, overlap_chars: int) -> list[str]:
    """Roughly equal parts of at most `part_chars`, each ending at a paragraph (else line,
    else sentence) break where one is near, and starting `overlap_chars` before the last ended."""
    if len(text) <= part_chars:
        return [text]
    count = -(-len(text) // (part_chars - overlap_chars))
    target = -(-len(text) // count) + overlap_chars
    parts: list[str] = []
    start = 0
    while start < len(text):
        end = min(len(text), start + min(target, part_chars))
        if end < len(text):
            window = text[end - target // 5 : end]  # look for a break in the last fifth
            for separator in ("\n\n", "\n", ". "):
                found = window.rfind(separator)
                if found != -1:
                    end = end - len(window) + found + len(separator)
                    break
        parts.append(text[start:end])
        if end >= len(text):
            break
        start = max(end - overlap_chars, start + 1)
    return parts
