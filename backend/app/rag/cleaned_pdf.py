"""The cleaned PDF: a copy of the uploaded PDF in which only the pages that needed cleaning
(scanned, handwritten or garbled) are replaced by the text the Read Pages model wrote out;
every other page is the original page, untouched. CPU-bound: run in the process pool.
Indian scripts are shaped with HarfBuzz and the bundled Noto fonts."""

from __future__ import annotations

import io
import re
from collections.abc import Callable
from pathlib import Path

from app import config

FONTS = Path(__file__).resolve().parent.parent / "assets" / "fonts"
# (family, file): Noto Sans is the main font; these fill in the scripts it lacks.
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
# The model may write Markdown: bold markers and heading hashes are dropped, the words kept.
MARKDOWN_BOLD = re.compile(r"\*\*(.+?)\*\*|__(.+?)__")
MARKDOWN_HEADING = re.compile(r"^#{1,6}\s+", re.MULTILINE)
POINTS_PER_MM = 72 / 25.4


def find_missing_parts() -> str | None:
    """Why the cleaned PDF can't be built on this server (a package or a font missing), or None."""
    import importlib.util

    packages = [
        name for name, module in (("fpdf2", "fpdf"), ("uharfbuzz", "uharfbuzz")) if not importlib.util.find_spec(module)
    ]
    if packages:
        return (
            f"The cleaned PDF needs the {' and '.join(packages)} package(s), which aren't installed on the server. "
            "Run: pip install -r requirements.txt (in the backend folder), then restart the backend."
        )
    fonts = ["NotoSans_400Regular.ttf", *(file for _, file in FALLBACK_FONTS)]
    missing = [file for file in fonts if not (FONTS / file).is_file()]
    if missing:
        return (
            f"The cleaned PDF's fonts are missing from {FONTS} ({', '.join(missing[:3])}...): "
            "copy app/assets/fonts from the release."
        )
    return None


def build_cleaned_pdf(original: bytes, replacements: dict[int, str], model_label: str) -> bytes:
    """A copy of `original` with each page in `replacements` (0-based index -> text written out
    by `model_label`) replaced by that text, on a page of the same size (more pages if it is
    long). The other pages are copied as they are."""
    from pypdf import PdfReader, PdfWriter

    reader = PdfReader(io.BytesIO(original))
    writer = PdfWriter()
    cover = _make_coverable()
    for index, page in enumerate(reader.pages):
        if index not in replacements:
            writer.add_page(page)
            continue
        width, height = float(page.mediabox.width), float(page.mediabox.height)
        if page.rotation % 180:  # a page turned on its side: write the text the way it reads
            width, height = height, width
        typed = _write_page(index + 1, replacements[index], model_label, width, height, cover)
        for new_page in PdfReader(io.BytesIO(typed)).pages:
            writer.add_page(new_page)
    writer.add_metadata({"/Title": "Cleaned copy", "/Creator": "Assistance to Judges"})
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


def _write_page(
    number: int, text: str, model_label: str, width: float, height: float, cover: Callable[[str], str]
) -> bytes:
    from fpdf import FPDF  # imported here: only the process pool needs it

    margin = config.CLEANED_PDF_MARGIN_MM * POINTS_PER_MM
    pdf = FPDF(unit="pt", format=(width, height))
    pdf.set_margins(margin, margin)
    pdf.set_auto_page_break(True, margin)
    pdf.add_font("Noto", "", str(FONTS / "NotoSans_400Regular.ttf"))
    for family, file in FALLBACK_FONTS:
        pdf.add_font(family, "", str(FONTS / file))
    pdf.set_fallback_fonts([family for family, _ in FALLBACK_FONTS], exact_match=False)
    pdf.set_text_shaping(True)
    pdf.add_page()
    pdf.set_font("Noto", "", config.CLEANED_PDF_NOTE_PT)
    pdf.set_text_color(110, 110, 110)
    pdf.multi_cell(
        0,
        config.CLEANED_PDF_NOTE_PT * 1.4,
        cover(f"Page {number}: written out from the page's image by {model_label}"),
        new_x="LMARGIN",
        new_y="NEXT",
    )
    pdf.ln(config.CLEANED_PDF_NOTE_PT)
    pdf.set_text_color(0, 0, 0)
    pdf.set_font("Noto", "", config.CLEANED_PDF_BODY_PT)
    pdf.multi_cell(
        0,
        config.CLEANED_PDF_BODY_PT * 1.45,
        cover(drop_markdown(text).strip() or "(no text on this page)"),
        align="L",
        new_x="LMARGIN",
        new_y="NEXT",
    )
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
