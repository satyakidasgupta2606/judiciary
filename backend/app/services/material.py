"""Material sent with each Ask AI question: search for the relevant parts, or send it all.

"Material" is the full text of every document in the folders chosen for the question. Each
document's character count is kept on its record (counted when embedded or first listed), so
deciding needs no file reads; only sending everything reads the documents' text.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Literal

from app import config
from app.deps import CaseContext, User
from app.infra.container import Services
from app.rag.vector_store import Hit
from app.services.documents import DocumentService

logger = logging.getLogger(__name__)

Sent = Literal["all", "search", "summaries"]


@dataclass
class MaterialSummary:
    total_chars: int  # characters in the documents that could be counted
    document_count: int
    uncounted_count: int  # documents whose text couldn't be read (an unknown size)


@dataclass
class SavedSummaries:
    document_ids: set[str]  # the saved summaries' document ids (searched instead of everything)
    missing: list[str]  # documents with no saved summary, so not searched


def describe_missing(missing: list[str]) -> str:
    shown = missing[: config.MATERIAL_MISSING_SUMMARIES_LISTED]
    more = len(missing) - len(shown)
    names = ", ".join(shown) + (f" and {more} more" if more else "")
    return f"{len(missing)} document(s) have no saved summary, so they weren't searched: {names}."


@dataclass
class WholeDocuments:
    hits: list[Hit]  # one per document, in folder then file order
    sent_chars: int
    warnings: list[str] = field(default_factory=list)


def choose_material(mode: str, summary: MaterialSummary) -> Sent:
    """What `mode` means for this material: auto sends everything only when its size is known
    and at most SEND_ALL_UNDER_CHARS (and there is something to send)."""
    if mode in ("search", "summaries", "documents"):  # documents here: the Court Room, which searches
        return "summaries" if mode == "summaries" else "search"
    is_small = 0 < summary.total_chars <= config.SEND_ALL_UNDER_CHARS
    return "all" if is_small and summary.uncounted_count == 0 else "search"


class MaterialService:
    def __init__(self, services: Services, case: CaseContext, user: User) -> None:
        self.services = services
        self.documents = DocumentService(services, case, user)

    async def summarize(self, categories: list[str]) -> MaterialSummary:
        total = documents = uncounted = 0
        for folder in dict.fromkeys(categories):
            for document in await self.documents.list_documents(folder):
                documents += 1
                if document.char_count is None:
                    uncounted += 1
                else:
                    total += document.char_count
        return MaterialSummary(total, documents, uncounted)

    async def find_summaries(self, categories: list[str]) -> SavedSummaries:
        """The saved summaries in these folders, and the documents that have none."""
        result = SavedSummaries(document_ids=set(), missing=[])
        for folder in dict.fromkeys(categories):
            documents = await self.documents.list_documents(folder)
            summarized = {document.summary_of for document in documents if document.summary_of}
            for document in documents:
                if document.summary_of:
                    result.document_ids.add(document.id)
                elif document.filename not in summarized:
                    result.missing.append(document.filename)
        return result

    async def gather(self, categories: list[str]) -> WholeDocuments:
        """Whole documents until SEND_ALL_MAX_CHARS; the document that crosses it is cut there."""
        budget = config.SEND_ALL_MAX_CHARS
        result = WholeDocuments(hits=[], sent_chars=0)
        skipped: list[str] = []
        left_out = 0
        for folder in dict.fromkeys(categories):
            for document in await self.documents.list_documents(folder):
                if result.sent_chars >= budget:
                    left_out += 1
                    continue
                try:
                    text = (await self.documents.get_text(folder, document.filename)).strip()
                except Exception:
                    logger.warning(
                        "Couldn't read a document to send", extra={"fields": {"filename": document.filename}}
                    )
                    skipped.append(document.filename)
                    continue
                if not text:
                    continue
                room = budget - result.sent_chars
                if len(text) > room:
                    text = text[:room]
                    result.warnings.append(
                        f"{document.filename} was cut after {room:,} characters: "
                        f"everything sent is limited to {budget:,}."
                    )
                result.hits.append(Hit(folder, document.filename, document.id, text, 1.0))
                result.sent_chars += len(text)
        if left_out:
            result.warnings.append(
                f"{left_out} document(s) weren't sent: the {budget:,}-character limit was reached first."
            )
        if skipped:
            result.warnings.append("Couldn't read, so not sent: " + ", ".join(skipped))
        return result
