"""A case's parties, from the free text kept on it ("1. Association for Democratic Reforms
2. Yogendra Yadav" or "A; B" or one per line) to a list of names."""

from __future__ import annotations

import re

_SEPARATORS = re.compile(r"[\n;]+")
_NUMBERING = re.compile(r"^\s*(?:\(?\d{1,3}[.)]|[ivxlc]{1,6}[.)]|[-•*])\s*", re.IGNORECASE)
_SAME_LINE_NUMBERING = re.compile(r"\s+(?=\(?\d{1,3}[.)]\s)")  # "1. A 2. B" on one line


def split_party_names(text: str) -> list[str]:
    """Each party once, in order, without list numbering or bullets."""
    names: list[str] = []
    for part in _SEPARATORS.split(text or ""):
        for piece in _SAME_LINE_NUMBERING.split(part):
            name = _NUMBERING.sub("", piece).strip(" ,.")
            if name and name.lower() not in (existing.lower() for existing in names):
                names.append(name)
    return names
