"""PDF pages one by one: their text layer, whether a page needs reading as an image, and
rendering pages to JPEG for the Read Pages model. CPU-bound: run in the process pool."""

from __future__ import annotations

import io
import re

from pypdf import PdfReader

from app import config

PAGE_NUMBER_LINE = re.compile(r"^\s*[\divxlcdmIVXLCDM\-–\s]{1,12}\s*$")  # "8", "- 8 -", "iv", "8-83"
LATIN_WORD = re.compile(r"[A-Za-z]{3,}")
VOWELS = set("aeiouyAEIOUY")


def extract_pdf_pages(data: bytes) -> list[str]:
    """Each page's text layer ("" for a page that can't be read)."""
    reader = PdfReader(io.BytesIO(data))
    pages: list[str] = []
    for page in reader.pages:
        try:
            pages.append(page.extract_text() or "")
        except Exception:  # one bad page must not lose the rest of the document
            pages.append("")
    return pages


def drop_page_numbers(text: str) -> str:
    """The page's text without lines that are only a stamped page number or range."""
    return "\n".join(line for line in text.splitlines() if not PAGE_NUMBER_LINE.match(line))


def get_page_marks(data: bytes) -> list[tuple[float, bool]]:
    """For each page, the share of it covered by pictures (1.0: a scanned page, even one the
    scanner put a text layer on), and whether notes are written on it (pen ink, typed notes or
    stamps added as annotations, e.g. a judge's handwritten remarks on a typed order)."""
    import pypdfium2 as pdfium
    import pypdfium2.raw as pdfium_raw

    note_types = {getattr(pdfium_raw, name) for name in config.READ_PAGES_NOTE_ANNOTATIONS}
    document = pdfium.PdfDocument(data)
    marks: list[tuple[float, bool]] = []
    try:
        for index in range(len(document)):
            page = document[index]
            width, height = page.get_size()
            area = 0.0
            for picture in page.get_objects(filter=[pdfium_raw.FPDF_PAGEOBJ_IMAGE], max_depth=3):
                left, bottom, right, top = picture.get_bounds()
                area += max(0.0, right - left) * max(0.0, top - bottom)
            has_notes = False
            for position in range(pdfium_raw.FPDFPage_GetAnnotCount(page.raw)):
                annotation = pdfium_raw.FPDFPage_GetAnnot(page.raw, position)
                has_notes = has_notes or pdfium_raw.FPDFAnnot_GetSubtype(annotation) in note_types
                pdfium_raw.FPDFPage_CloseAnnot(annotation)
            marks.append((min(1.0, area / max(width * height, 1.0)), has_notes))
            page.close()
    finally:
        document.close()
    return marks


def find_pages_to_read(data: bytes) -> tuple[list[str], list[bool]]:
    """Each page's text layer, and whether it must be read as an image."""
    pages = extract_pdf_pages(data)
    try:
        marks = get_page_marks(data)
    except Exception:  # a PDF pdfium can't open: judge by the text alone
        marks = [(0.0, False)] * len(pages)
    marks += [(0.0, False)] * (len(pages) - len(marks))
    return pages, [
        has_notes or needs_reading(text, share) for text, (share, has_notes) in zip(pages, marks, strict=False)
    ]


def needs_reading(text: str, image_coverage: float = 0.0) -> bool:
    """True for a scanned or photo page (pictures cover most of it), a page with almost no text
    besides a stamped page number, or one whose text is garbled: mostly symbols, or Latin
    "words" without vowels (Hindi typed in an old non-Unicode font such as Kruti Dev)."""
    if image_coverage >= config.READ_PAGES_MIN_IMAGE_COVERAGE:
        return True
    body = drop_page_numbers(text)
    letters = sum(character.isalpha() for character in body)
    if letters < config.READ_PAGES_MIN_LETTERS:
        return True
    visible = sum(not character.isspace() for character in body)
    if letters / max(visible, 1) < config.READ_PAGES_MIN_LETTER_RATIO:
        return True
    words = LATIN_WORD.findall(body)
    if len(words) >= 20:
        without_vowels = sum(not (set(word) & VOWELS) for word in words)
        if without_vowels / len(words) > config.READ_PAGES_MAX_CONSONANT_WORD_RATIO:
            return True
    return False


def render_pdf_pages(data: bytes, page_indexes: list[int], dpi: int) -> list[bytes]:
    """JPEG images of the given pages (0-based): a quarter the size of PNG, as readable."""
    import pypdfium2 as pdfium  # imported here: only the process pool needs it

    document = pdfium.PdfDocument(data)
    images: list[bytes] = []
    try:
        for index in page_indexes:
            page = document[index]
            bitmap = page.render(scale=dpi / 72, may_draw_forms=True)  # annotations (notes) included
            buffer = io.BytesIO()
            bitmap.to_pil().convert("RGB").save(buffer, format="JPEG", quality=85)
            images.append(buffer.getvalue())
            page.close()
    finally:
        document.close()
    return images


def join_pages(pages: list[str]) -> str:
    """The document's text with a "[Page n]" line before each page, so passages keep their page."""
    return "\n\n".join(f"[Page {number}]\n{text.strip()}" for number, text in enumerate(pages, 1) if text.strip())
