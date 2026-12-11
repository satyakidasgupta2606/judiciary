"""Identifiers and paths of case files on the local disk (under DOCUMENTS_ROOT).

    <court>/<case-id>/documents/<folder>/<filename>      e.g. supreme-court/wp-c-640-2025/documents/acts/RP Act.pdf
    <court>/<case-id>/faiss/<folder>/index.faiss + metadata.json

Court, case and folder names are lowercase kebab-case. Filenames are the user's
own (cleaned), so files can be copied into a folder by hand and still be found.
"""

from __future__ import annotations

import re
import unicodedata

from app import config
from app.core.errors import AppError

_SAFE_FILENAME = re.compile(r"[^A-Za-z0-9 ._()\-,&']+")
_NON_SLUG_CHARS = re.compile(r"[^a-z0-9]+")


def build_slug(value: str) -> str:
    """Lowercase kebab-case: 'WP(C) 640/2025' -> 'wp-c-640-2025', 'Supreme Court' -> 'supreme-court'."""
    ascii_value = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode("ascii")
    return _NON_SLUG_CHARS.sub("-", ascii_value.lower()).strip("-")


def build_case_id(case_number: str) -> str:
    """Case id (Firestore id, URL segment and folder name) from the case number.

    Case numbers that differ only in punctuation or case ('WP(C) 1/2025' and
    'wp c 1-2025') get the same id, so the second is rejected as a duplicate."""
    case_id = build_slug(case_number)[: config.CASE_ID_MAX_CHARS].strip("-")
    if not case_id:
        raise AppError(422, "invalid_case_number", "The case number needs at least one letter or digit.")
    return case_id


def build_case_prefix(court: str, case_id: str) -> str:
    return f"{build_slug(court)}/{case_id}"


def build_documents_folder(prefix: str, folder: str) -> str:
    return f"{prefix}/documents/{folder}"


def build_document_path(prefix: str, folder: str, filename: str) -> str:
    return f"{prefix}/documents/{folder}/{filename}"


def build_document_text_path(prefix: str, folder: str, filename: str) -> str:
    """A document's text with its image pages read (Read Pages), outside the documents folder."""
    return f"{prefix}/document-text/{folder}/{filename}.txt"


def build_document_cleaned_path(prefix: str, folder: str, filename: str) -> str:
    """The cleaned PDF (the text that is embedded, one original page per page), built when first downloaded."""
    return f"{prefix}/document-text/{folder}/{filename}.cleaned.pdf"


def build_document_pages_path(prefix: str, folder: str, filename: str) -> str:
    """Which of a document's pages were read (and their text), and which couldn't be."""
    return f"{prefix}/document-text/{folder}/{filename}.pages.json"


def build_summary_prompt_path(prefix: str, folder: str, filename: str) -> str:
    """A saved summary's prompt (JSON), outside the documents folder so it is never listed."""
    return f"{prefix}/summary-prompts/{folder}/{filename}.json"


def build_index_folder(prefix: str, folder: str) -> str:
    return f"{prefix}/faiss/{folder}/"


def build_folder_label(folder: str) -> str:
    """Label for a folder the user created: 'land-records' -> 'Land Records'."""
    return " ".join(word.capitalize() for word in folder.split("-"))


def build_document_id(case_id: str, category: str, filename: str) -> str:
    """Firestore id for a document record: one record per case, category and filename,
    so uploading a file with the same name replaces the earlier one."""
    return f"{case_id}__{category}__{filename}".replace("/", "-")


def build_safe_segment(text: str, *, max_chars: int = 120) -> str:
    """A readable storage folder/file name from free text ('WP(C) 640/2025' -> 'WP(C) 640-2025'):
    letters, digits, spaces and . , ( ) - _ only; no path separators; never empty."""
    cleaned = re.sub(r"[^\w .,()\-]", "-", unicodedata.normalize("NFKC", text), flags=re.UNICODE)
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .-")[:max_chars].strip(" .-")
    return cleaned or "untitled"


def sanitize_filename(raw: str | None, *, allowed_extensions: tuple[str, ...]) -> str:
    """Server-side storage name from a client filename: no path parts, a
    conservative character set, bounded length, and an allowed extension."""
    name = unicodedata.normalize("NFKC", (raw or "").replace("\\", "/").rsplit("/", 1)[-1]).strip()
    name = _SAFE_FILENAME.sub("_", name).strip(" .")
    stem, dot, extension = name.rpartition(".")
    extension = f".{extension.lower()}" if dot else ""
    if extension not in allowed_extensions:
        raise AppError(415, "unsupported_file_type", f"Only {', '.join(allowed_extensions)} files are accepted.")
    stem = (stem or "document")[: config.FILENAME_MAX_CHARS - len(extension)].rstrip(" .") or "document"
    return f"{stem}{extension}"
