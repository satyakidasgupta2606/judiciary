"""Names a transcription should spell right: the case's short name, parties and advocates,
plus any others the caller has (the bench). Sent to Gemini 3.5 Transcribe as custom vocabulary."""

from __future__ import annotations

from collections.abc import Iterable
from typing import Any

from app import config
from app.domain.parties import split_party_names


def build_case_vocabulary(case: dict[str, Any], extra: Iterable[str] = ()) -> list[str]:
    """Each name once (case-insensitive), the bench and advocates first, at most
    TRANSCRIBE_VOCABULARY_MAX_COUNT."""
    names: list[str] = [*extra]
    for key in ("petitioner_lawyers", "respondent_lawyers"):
        names += [str(lawyer.get("name", "")) for lawyer in case.get(key) or [] if isinstance(lawyer, dict)]
    names.append(str(case.get("short_case_name", "")))
    for key in ("petitioners", "respondents"):
        names += split_party_names(str(case.get(key, "")))
    seen: set[str] = set()
    vocabulary = []
    for name in (name.strip() for name in names):
        if name and name.lower() not in seen:
            seen.add(name.lower())
            vocabulary.append(name)
    return vocabulary[: config.TRANSCRIBE_VOCABULARY_MAX_COUNT]
