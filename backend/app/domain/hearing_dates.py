"""Hearing dates on court proceedings: shown as court documents write them ("6 December 2026"),
and read back from such text ("22nd Jan 2026", "6 December 2026", "22/01/2026") as ISO dates."""

from __future__ import annotations

import datetime as dt
import re

_ORDINAL = re.compile(r"(\d{1,2})(?:st|nd|rd|th)\b", re.IGNORECASE)


def format_hearing_date(iso_date: str) -> str:
    """'2026-12-06' -> '6 December 2026'. Anything else is returned unchanged."""
    try:
        day = dt.date.fromisoformat(iso_date)
    except ValueError:
        return iso_date
    return f"{day.day} {day.strftime('%B %Y')}"


def parse_hearing_date(text: str | None) -> str | None:
    """A date as written in a proceeding -> 'YYYY-MM-DD'; None when it can't be read."""
    cleaned = _ORDINAL.sub(r"\1", (text or "").strip()).replace(",", " ")
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"\bSept\b", "Sep", cleaned, flags=re.IGNORECASE)  # "1st Sept 2025", common in India
    for pattern in ("%d %B %Y", "%d %b %Y", "%d/%m/%Y", "%d-%m-%Y", "%d/%m/%y", "%d-%m-%y", "%Y-%m-%d"):
        try:
            return dt.datetime.strptime(cleaned, pattern).date().isoformat()
        except ValueError:
            continue
    return None
