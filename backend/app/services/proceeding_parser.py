"""
Court-proceeding text parsing (header, date).

Judges are NOT read from the text (dropped on Dec 8, 2026: the guesses picked up reporters'
names and titles). They are chosen in the app: on upload, with the edit icon, or by the Court
Room when a hearing ends.

Ported unchanged from the Streamlit app's proceeding_parser.py. Used for both
uploaded PDFs and saved audio transcripts.

IMPORTANT -- this only works on text pypdf can already pull out of the PDF
(see pdf_utils.extract_text_from_pdf). There is no OCR anywhere in this app:
a scanned/image-only PDF (no selectable text layer) extracts as an empty
string, and every pattern below simply finds nothing to match against. If
the date comes up blank on a document that clearly has visible, selectable
text, that's a parsing-pattern gap (see below), not a scanning problem.

pypdf's extraction is also known to silently drop whitespace between
visually-separate page elements (e.g. a styled byline/date block vs. flowing
body text) -- so matching is done with FLEXIBLE whitespace wherever a known
literal string (like one of config.PROCEEDING_AUTHORS) is searched for, rather than
an exact substring match.

The date is matched with a few common conventions, tried in order until one succeeds:
  Date:    an explicit 'Dated:' / 'Date:' / 'Order dated' label, then (as a
           last resort) a date appearing shortly after one of a known set of
           reporter bylines (PROCEEDING_AUTHORS in app/config.py).
If a document still comes up blank, its extracted 'header' (always just the
PDF's first non-blank line) is a quick way to spot the pattern it's using so
these regexes can be extended further.
"""

import re
from typing import Any

from app import config

DATE_PATTERN = r"(\d{1,2}[a-zA-Z]{0,2}\s*[A-Za-z]+\s*\d{4}|\d{1,2}[/-]\d{1,2}[/-]\d{2,4})"

_DATE_LABEL_PATTERN = re.compile(r"(?:Order\s+)?Dated?\s*[:.]?\s*" + DATE_PATTERN, re.IGNORECASE)


def normalise_markdown_links(text: str) -> str:
    """Turn '[Advay Vora](https://...)' into plain 'Advay Vora'."""
    return re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)


def _find_flexible(text: str, literal: str) -> int:
    """Like str.find(), but tolerant of pypdf dropping/collapsing
    whitespace between words in `literal` (common for styled byline/date
    elements). Returns the match's END index, or -1 if not found."""
    pattern = re.compile(r"\s*".join(re.escape(word) for word in literal.split()), re.IGNORECASE)
    match = pattern.search(text)
    return match.end() if match else -1


def _extract_date(text: str) -> str:
    match = _DATE_LABEL_PATTERN.search(text)
    if match:
        return match.group(1)

    for author in config.PROCEEDING_AUTHORS:
        end_idx = _find_flexible(text, author)
        if end_idx != -1:
            tail = text[end_idx : end_idx + 60]
            match = re.search(DATE_PATTERN, tail)
            if match:
                return match.group(1)

    return ""


def parse_court_proceeding(raw_text: str) -> dict[str, Any]:
    text = normalise_markdown_links(raw_text)
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    header = lines[0] if lines else "Untitled proceeding"

    return {
        "header": header,
        "hearing_date": _extract_date(text),
    }
