"""Text extraction and chunking.

`extract_text` is CPU-bound (pypdf) and is run in the process pool, never on
the event loop. It reads only a PDF's text layer: scanned, photo and garbled pages are
read by the Read Pages model when it is cleaned (app/services/page_reader.py), and everything
uses that text through DocumentService.get_text.
"""

from __future__ import annotations

import io
import re

from langchain_text_splitters import RecursiveCharacterTextSplitter
from pypdf import PdfReader

from app import config

# A line that is only a Markdown divider: ---, ***, ___ (3 or more, spaces allowed).
DIVIDER_LINE = re.compile(r"^[ \t]*([-*_])[ \t]*(?:\1[ \t]*){2,}$", re.MULTILINE)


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
    text = DIVIDER_LINE.sub("", text).strip()
    if not text:
        return []
    splitter = RecursiveCharacterTextSplitter(chunk_size=chunk_size_chars, chunk_overlap=chunk_overlap_chars)
    return join_scraps(splitter.split_text(text), min(config.CHUNK_MIN_CHARS, chunk_size_chars // 4))


def join_scraps(chunks: list[str], min_chars: int) -> list[str]:
    """Join each chunk shorter than `min_chars` to its neighbour: a heading to the chunk after
    it, the last scrap (a signature) to the chunk before. A scrap the neighbour already holds
    (carried there as overlap) is dropped, as is one with no letters or digits. The joined
    chunk may pass the Chunk Size by under `min_chars`."""
    kept = [chunk for chunk in chunks if any(character.isalnum() for character in chunk)]
    result: list[str] = []
    waiting = ""  # scraps to put in front of the next chunk
    for chunk in kept:
        if waiting and not chunk.startswith(waiting):
            chunk = f"{waiting}\n\n{chunk}"
        waiting = ""
        if len(chunk) < min_chars and chunk is not kept[-1]:
            waiting = chunk
            continue
        result.append(chunk)
    if result and len(result[-1]) < min_chars and len(result) > 1:
        scrap = result.pop()
        if not result[-1].endswith(scrap):
            result[-1] = f"{result[-1]}\n\n{scrap}"
    return result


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
