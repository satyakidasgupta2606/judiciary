"""The cleaned PDF: a document's text as it is embedded and summarized (its image, handwritten
and garbled pages written out by the Read Pages model, the rest from its text layer), one
original page per page, so a judge can check what the model read. CPU-bound: run in the
process pool. Indian scripts are shaped with HarfBuzz and the bundled Noto fonts."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

from app import config

PAGE_MARKER = re.compile(r"^\[Page (\d+)\]$", re.MULTILINE)
# The model may write Markdown: bold markers and heading hashes are dropped, the words kept.
MARKDOWN_BOLD = re.compile(r"\*\*(.+?)\*\*|__(.+?)__")
MARKDOWN_HEADING = re.compile(r"^#{1,6}\s+", re.MULTILINE)
FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
# (family, file): the first is the main font; the others fill in the scripts it lacks.
FALLBACK_FONTS: tuple[tuple[str, str], ...] = (
    ("NotoDevanagari", "NotoSansDevanagari_400Regular.ttf"),
    ("NotoBengali", "NotoSansBengali_400Regular.ttf"),
    ("NotoGujarati", "NotoSansGujarati_400Regular.ttf"),
    ("NotoGurmukhi", "NotoSansGurmukhi_400Regular.ttf"),
    ("NotoOriya", "NotoSansOriya_400Regular.ttf"),
    ("NotoTamil", "NotoSansTamil_400Regular.ttf"),
    ("NotoTelugu", "NotoSansTelugu_400Regular.ttf"),
    ("NotoKannada", "NotoSansKannada_400Regular.ttf"),
    ("NotoMalayalam", "NotoSansMalayalam_400Regular.ttf"),
)
# Characters no bundled font has (emoji, rare symbols) would stop the PDF; they become this.
MISSING_GLYPH = "?"


@dataclass(frozen=True)
class CleanedPage:
    number: int  # 1-based, as in the original
    text: str
    read_by: str | None  # the Read Pages model that wrote it out; None: the page's own text layer
    is_failed: bool = False  # the model returned nothing: its own text is kept


def split_pages(text: str) -> dict[int, str]:
    """A document's text (with "[Page n]" lines, see rag.pages.join_pages) by page number."""
    found = list(PAGE_MARKER.finditer(text))
    if not found:
        return {1: text.strip()} if text.strip() else {}
    pages: dict[int, str] = {}
    for position, marker in enumerate(found):
        end = found[position + 1].start() if position + 1 < len(found) else len(text)
        pages[int(marker.group(1))] = text[marker.end() : end].strip()
    return pages


def build_cleaned_pdf(filename: str, pages: list[CleanedPage], page_count: int, unread_count: int = 0) -> bytes:
    """`unread_count`: pages that needed reading from their images but no Read Pages model was chosen."""
    from fpdf import FPDF  # imported here: only the process pool needs it

    pdf = FPDF(format="A4")
    pdf.set_margins(config.CLEANED_PDF_MARGIN_MM, config.CLEANED_PDF_MARGIN_MM)
    pdf.set_auto_page_break(True, config.CLEANED_PDF_MARGIN_MM)
    pdf.add_font("Noto", "", str(FONTS / "NotoSans_400Regular.ttf"))
    pdf.add_font("Noto", "B", str(FONTS / "NotoSans_700Bold.ttf"))
    for family, file in FALLBACK_FONTS:
        pdf.add_font(family, "", str(FONTS / file))
    pdf.set_fallback_fonts([family for family, _ in FALLBACK_FONTS], exact_match=False)
    pdf.set_text_shaping(True)
    pdf.set_title(f"{filename} - cleaned")
    pdf.set_creator("Assistance to Judges")
    covered = _make_coverable()

    by_number = {page.number: page for page in pages}
    read = [page.number for page in pages if page.read_by]
    model = next((page.read_by for page in pages if page.read_by), None)
    pdf.add_page()
    pdf.set_font("Noto", "B", config.CLEANED_PDF_TITLE_PT)
    pdf.multi_cell(
        0, config.CLEANED_PDF_TITLE_PT * 0.5, covered(f"{filename} - cleaned text"), new_x="LMARGIN", new_y="NEXT"
    )
    pdf.set_font("Noto", "", config.CLEANED_PDF_NOTE_PT)
    pdf.set_text_color(90, 90, 90)
    about = (
        f"{len(read)} of {page_count} pages written out from their images by {model}: {describe_numbers(read)}. "
        "The other pages are the PDF's own text."
        if read
        else f"{unread_count} of {page_count} pages look like images, handwriting or garbled text, but no Read "
        "Pages model was chosen, so every page is the PDF's own text."
        if unread_count
        else f"All {page_count} pages are the PDF's own text; none needed reading from images."
    )
    pdf.multi_cell(
        0,
        config.CLEANED_PDF_NOTE_PT * 0.5,
        about + " This is the text that is embedded and summarized.",
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.set_text_color(0, 0, 0)
    for number in range(1, page_count + 1):
        page = by_number.get(number)
        if number > 1:
            pdf.add_page()
        else:
            pdf.ln(4)
        pdf.set_font("Noto", "B", config.CLEANED_PDF_HEADING_PT)
        source = ""
        if page and page.read_by:
            source = f" - written out from the image by {page.read_by}"
        elif page and page.is_failed:
            source = " - the model could not read the image; its own text"
        pdf.cell(
            0, config.CLEANED_PDF_HEADING_PT * 0.6, covered(f"Page {number}{source}"), new_x="LMARGIN", new_y="NEXT"
        )
        pdf.ln(1)
        pdf.set_font("Noto", "", config.CLEANED_PDF_BODY_PT)
        body = drop_markdown(page.text) if page and page.text else "(no text on this page)"
        pdf.multi_cell(0, config.CLEANED_PDF_BODY_PT * 0.5, covered(body), align="L", new_x="LMARGIN", new_y="NEXT")
    return bytes(pdf.output())


def _make_coverable() -> Callable[[str], str]:
    """A function that replaces characters none of the fonts has, so they can't stop the PDF."""
    from fontTools.ttLib import TTFont

    covered: set[int] = {ord(character) for character in "\n\t "}
    for file in ["NotoSans_400Regular.ttf", *(file for _, file in FALLBACK_FONTS)]:
        covered.update(TTFont(FONTS / file, lazy=True).getBestCmap())

    def clean(text: str) -> str:
        return "".join(character if ord(character) in covered else MISSING_GLYPH for character in text)

    return clean


def drop_markdown(text: str) -> str:
    """ "## ORDER" -> "ORDER", "**Facts.**" -> "Facts."."""
    return MARKDOWN_HEADING.sub("", MARKDOWN_BOLD.sub(lambda match: match.group(1) or match.group(2), text))


def describe_numbers(numbers: list[int]) -> str:
    """[3, 4, 5, 9] -> "3-5, 9"."""
    runs: list[str] = []
    for number in sorted(numbers):
        if runs and number == int(runs[-1].split("-")[-1]) + 1:
            runs[-1] = f"{runs[-1].split('-')[0]}-{number}"
        else:
            runs.append(str(number))
    return ", ".join(runs)
