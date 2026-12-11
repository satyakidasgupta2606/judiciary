"""Text extraction and chunking.

`extract_text` is CPU-bound (pypdf) and is run in the process pool, never on
the event loop. It reads only a PDF's text layer: scanned, photo and garbled pages are
read by the Read Pages model on embedding (app/services/page_reader.py), and everything
uses that text through DocumentService.get_text.
"""

from __future__ import annotations

import io

from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader


def extract_text(filename: str, data: bytes) -> str:
    """Plain text of a PDF or UTF-8 text file. Module-level so it can be pickled
    into a ProcessPoolExecutor."""
    if filename.lower().endswith(".txt"):
        return data.decode("utf-8", errors="replace")
    reader = PdfReader(io.BytesIO(data))
    pages: list[str] = []
    for page in reader.pages:
        try:
            pages.append(page.extract_text() or "")
        except Exception:  # one bad page must not lose the rest of the document
            pages.append("")
    return "\n".join(pages)


def split_text(text: str, *, chunk_size_chars: int, chunk_overlap_chars: int) -> list[str]:
    """Chunk for embedding: explicit size/overlap from app/config.py."""
    text = text.strip()
    if not text:
        return []
    splitter = RecursiveCharacterTextSplitter(chunk_size=chunk_size_chars, chunk_overlap=chunk_overlap_chars)
    return splitter.split_text(text)


def split_sequential(text: str, *, size_chars: int, overlap_chars: int) -> list[str]:
    """Sequential excerpts for map-reduce over a whole judgement (order matters)."""
    text = text.strip()
    if not text:
        return []
    parts: list[str] = []
    start, n = 0, len(text)
    while start < n:
        end = min(start + size_chars, n)
        parts.append(text[start:end])
        if end == n:
            break
        start = end - overlap_chars
    return parts
