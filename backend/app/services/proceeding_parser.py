"""
Court-proceeding text parsing (header, judges, date).

Ported unchanged from the Streamlit app's proceeding_parser.py. Used for both
uploaded PDFs and saved audio transcripts.

IMPORTANT -- this only works on text pypdf can already pull out of the PDF
(see pdf_utils.extract_text_from_pdf). There is no OCR anywhere in this app:
a scanned/image-only PDF (no selectable text layer) extracts as an empty
string, and every pattern below simply finds nothing to match against. If
judges/date come up blank on a document that clearly has visible, selectable
text, that's a parsing-pattern gap (see below), not a scanning problem.

pypdf's extraction is also known to silently drop whitespace between
visually-separate page elements (e.g. a styled byline/date block vs. flowing
body text) -- so matching is done with FLEXIBLE whitespace wherever a known
literal string (like one of config.PROCEEDING_AUTHORS) is searched for, rather than
an exact substring match.

Judges and the date are each matched with a few common conventions, tried in
order until one succeeds:
  Judges:  an explicit 'Judge(s): NAME[, NAME ...]' label (splits on
           commas/'AND'/'&' for a multi-judge bench), a 'CORAM:' / 'Before:'
           block, any "HON'BLE ... JUSTICE NAME" mention elsewhere in the
           text, and finally a loose 'Judge(s) NAME' fallback with no colon
           required (for backward compatibility with older documents).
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

# An explicit 'Judge:' or 'Judges:' label followed by one or more names --
# on the SAME line, or on the line(s) right after the label. pypdf commonly
# splits a label and its value onto separate output lines when they're
# styled differently on the page (e.g. a bold 'Judges:' label next to
# plain-weight names), even though they render on one visual line -- so the
# captured block spans lines, stopping at the first blank line or a line
# that looks like a byline ('Name Name | date'), whichever comes first.
_JUDGES_LABEL_PATTERN = re.compile(
    r"Judges?\s*:?[ \t]*\n?(.+?)(?=\n[ \t]*\n|\n[A-Z][a-zA-Z.']*(?:\s+[A-Z][a-zA-Z.']*)*\s*\||\Z)",
    re.IGNORECASE | re.DOTALL,
)

# A CORAM: / Before: block -- everything up to a blank line or the start of
# the document body (an 'ORDER'/'JUDGMENT' heading, or a new 'IN THE ...'
# case-title line), which may name one or several judges.
_CORAM_PATTERN = re.compile(
    r"(?:CORAM|BEFORE)\s*[:.]?\s*(.+?)(?=\n\s*\n|\n\s*(?:ORDER|JUDGMENT|IN THE)\b|\Z)",
    re.IGNORECASE | re.DOTALL,
)

# Any "HON'BLE MR./MS./DR. JUSTICE NAME" mention anywhere in the text.
_HONBLE_JUSTICE_PATTERN = re.compile(r"HON'?BLE[^\n]*?JUSTICE\s+([A-Z][A-Za-z.\s]{2,60})", re.IGNORECASE)

# Loose fallback (original behaviour): 'Judge'/'Judges' followed by a name,
# no colon required -- kept last so the stricter patterns above get first
# crack, since this one is more prone to false positives.
_JUDGE_LOOSE_PATTERN = re.compile(r"Judges?[:\s]+([A-Z][A-Za-z.,&\s]{2,80})")

_DATE_LABEL_PATTERN = re.compile(r"(?:Order\s+)?Dated?\s*[:.]?\s*" + DATE_PATTERN, re.IGNORECASE)


def normalise_markdown_links(text: str) -> str:
    """Turn '[Advay Vora](https://...)' into plain 'Advay Vora'."""
    return re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)


def _dedupe(items: list[str]) -> list[str]:
    seen = set()
    out = []
    for item in items:
        if item and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _names_from_block(block: str) -> list[str]:
    """Split a multi-line Judges:/CORAM:/Before: block into individual judge
    names -- handles one-per-line ('CORAM:\\nHON'BLE ... JUSTICE A\\nHON'BLE
    ... JUSTICE B') as well as a single line joining several names with
    commas/'AND'/'&'."""
    pieces = re.split(r"\n|,| AND | & ", block, flags=re.IGNORECASE)
    names = []
    for piece in pieces:
        piece = piece.strip(" .,-")
        if not piece:
            continue
        justice_match = re.search(r"JUSTICE\s+(.+)", piece, re.IGNORECASE)
        if justice_match:
            piece = justice_match.group(1).strip(" .,-")
        if piece:
            names.append(piece)
    return names


def _plausible_names(names: list[str], max_names: int = 8, max_words_per_name: int = 8) -> bool:
    """Sanity check applied after a multi-line capture (Judges:/CORAM:
    blocks can, in the worst case, overshoot into an unrelated paragraph if
    a document has no blank line or byline to stop at) -- rejects results
    that don't look like a plausible judge/bench listing, so callers fall
    through to a narrower pattern instead of returning garbage."""
    if not names or len(names) > max_names:
        return False
    return all(len(n.split()) <= max_words_per_name for n in names)


def _extract_judges(text: str) -> list[str]:
    match = _JUDGES_LABEL_PATTERN.search(text)
    if match:
        names = _dedupe(_names_from_block(match.group(1)))
        if _plausible_names(names):
            return names

    match = _CORAM_PATTERN.search(text)
    if match:
        names = _dedupe(_names_from_block(match.group(1)))
        if _plausible_names(names):
            return names

    names = _dedupe([m.strip(" .,-") for m in _HONBLE_JUSTICE_PATTERN.findall(text)])
    if names:
        return names

    names = []
    for m in _JUDGE_LOOSE_PATTERN.findall(text):
        first_line = m.strip().splitlines()[0]
        names.extend(_names_from_block(first_line))
    return _dedupe(names)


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
        "judges": _extract_judges(text),
        "hearing_date": _extract_date(text),
    }
