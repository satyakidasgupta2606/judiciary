"""Ask AI with whole documents and no search (material "documents"): every document of one
folder, as its cleaned text or its saved summary, is packed into groups of up to
DOCUMENTS_GROUP_CHARS; the model reads the groups one after another and revises its answer
each time (a "refine" chain). Meant for broad questions ("what are the chances of the writ
petition?") that a search for passages can't answer.

Caching: each group's documents come first in its prompt (after fixed instructions and the case
details) and don't change between questions, so OpenAI and Gemini can read them from their
prompt cache on the next question; the question and the answer so far come after them."""

from __future__ import annotations

import time
from collections.abc import AsyncGenerator
from dataclasses import dataclass, field
from typing import Any

from langchain_core.messages import AIMessageChunk, BaseMessage

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.infra.container import Services
from app.llm.errors import reporting_model_errors
from app.llm.models import ModelSpec
from app.llm.output import Usage, get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import (
    GROUP_LAST,
    GROUP_MORE,
    GROUP_PROMPT,
    GROUP_STEP_FIRST,
    GROUP_STEP_NEXT,
    GROUP_STEP_ONLY,
)
from app.rag.parts import split_into_parts
from app.services.documents import DocumentService
from app.services.material import describe_missing


@dataclass
class GroupDocument:
    citation_number: int
    category: str
    filename: str
    text: str


@dataclass
class DocumentGroups:
    folder: str
    documents: list[GroupDocument]
    groups: list[str]  # each group's <documents> block
    warnings: list[str]

    @property
    def total_chars(self) -> int:
        return sum(len(document.text) for document in self.documents)


async def gather_document_groups(
    services: Services, case: CaseContext, user: User, folder: str, source: str
) -> DocumentGroups:
    """One folder's documents, whole: `cleaned` sends each document's cleaned text (or the
    original's when no page needed cleaning; PDFs not cleaned yet are left out and named), and
    `summaries` sends the saved summaries (documents without one are named)."""
    documents_service = DocumentService(services, case, user)
    listed = await documents_service.list_documents(folder)
    documents: list[GroupDocument] = []
    left_out: list[str] = []
    if source == "summaries":
        summarized = {document.summary_of for document in listed if document.summary_of}
        for document in listed:
            if document.summary_of:
                text = (await documents_service.get_text(folder, document.filename)).strip()
                if text:
                    documents.append(GroupDocument(len(documents) + 1, folder, document.filename, text))
            elif document.filename not in summarized:
                left_out.append(document.filename)
        warnings = [describe_missing(left_out).replace("weren't searched", "weren't sent")] if left_out else []
    else:
        for document in listed:
            if document.summary_of:  # a saved summary repeats its document
                continue
            try:
                text = (await documents_service.get_checked_text(folder, document.filename)).strip()
            except AppError as error:
                if not isinstance(error.detail, dict) or error.detail.get("code") != "not_cleaned":
                    raise
                left_out.append(document.filename)
                continue
            if text:
                documents.append(GroupDocument(len(documents) + 1, folder, document.filename, text))
        warnings = [describe_not_cleaned(left_out)] if left_out else []
    if not documents:
        what = "saved summaries" if source == "summaries" else "cleaned documents"
        raise AppError(
            422,
            "no_documents",
            f"The folder has no {what} to send"
            + (f" ({describe_names(left_out)} left out)." if left_out else ".")
            + (
                " Summarize documents and click Save." if source == "summaries" else " Clean them first (scanner icon)."
            ),
        )
    groups = build_groups(documents, config.DOCUMENTS_GROUP_CHARS)
    if len(groups) > config.DOCUMENTS_MAX_GROUPS:
        raise AppError(
            422,
            "too_many_groups",
            f"The folder's documents fill {len(groups)} groups of {config.DOCUMENTS_GROUP_CHARS:,} characters; at most "
            f"{config.DOCUMENTS_MAX_GROUPS} are read for one question. Send the saved summaries instead, or search.",
        )
    return DocumentGroups(folder, documents, groups, warnings)


def build_groups(documents: list[GroupDocument], max_chars: int) -> list[str]:
    """Documents in order, packed into groups of up to `max_chars`; a document longer than that is
    cut at paragraph breaks into parts that start new groups, each part labelled."""
    pieces: list[str] = []
    for document in documents:
        parts = split_into_parts(document.text, max_chars - 200, 0)
        for number, part in enumerate(parts, 1):
            label = f" (part {number} of {len(parts)})" if len(parts) > 1 else ""
            pieces.append(
                f"[{document.citation_number}] Source: {document.category} — {document.filename}{label}\n{part}"
            )
    groups: list[list[str]] = [[]]
    size = 0
    for piece in pieces:
        if groups[-1] and size + len(piece) > max_chars:
            groups.append([])
            size = 0
        groups[-1].append(piece)
        size += len(piece)
    return ["\n\n---\n\n".join(group) for group in groups]


def describe_names(names: list[str]) -> str:
    shown = names[: config.MATERIAL_MISSING_SUMMARIES_LISTED]
    more = len(names) - len(shown)
    return ", ".join(shown) + (f" and {more} more" if more else "")


def describe_not_cleaned(names: list[str]) -> str:
    return f"{len(names)} document(s) aren't cleaned yet, so they weren't sent: {describe_names(names)}."


@dataclass
class GroupAnswer:
    """The answer after the last group, and what reading every group cost."""

    answer: str = ""
    usage: Usage = field(default_factory=Usage)
    is_cut_off: bool = False
    warnings: list[str] = field(default_factory=list)
    last_messages: list[BaseMessage] = field(default_factory=list)
    seconds: float = 0.0


async def answer_in_groups(
    model: Any,
    spec: ModelSpec,
    material: DocumentGroups,
    *,
    question: str,
    case_block: str,
    history: list[BaseMessage],
    result: GroupAnswer,
    run_config: dict[str, Any] | None = None,
) -> AsyncGenerator[dict[str, Any], None]:
    """Read the groups in order, revising the answer after each; yields {"type": "reading",
    "group", "group_count"} before each group and {"type": "token", "text"} for the final answer
    as it is written. `result` holds the answer and the usage once it ends."""
    started = time.monotonic()
    total = len(material.groups)
    draft = ""
    for number, context in enumerate(material.groups, 1):
        yield {"type": "reading", "group": number, "group_count": total}
        is_last = number == total
        if total == 1:
            step = GROUP_STEP_ONLY
        elif number == 1:
            step = GROUP_STEP_FIRST
        else:
            step = GROUP_STEP_NEXT.format(previous=number - 1, draft=draft, more=GROUP_LAST if is_last else GROUP_MORE)
        inputs = {
            "case_block": case_block,
            "group_number": number,
            "group_count": total,
            "folder": material.folder,
            "context": context,
            "history": history,
            "question": question,
            "step": step,
        }
        prompt_chars = len(context) + len(step) + len(question) + len(case_block)
        chain = GROUP_PROMPT | model
        if not is_last:
            with reporting_model_errors(spec.label, spec.provider):
                message = await chain.ainvoke(inputs, config=run_config)
            text = get_message_text(message).strip()
            result.usage = result.usage + get_usage(message, prompt_chars=prompt_chars)
            if not text:
                raise AppError(
                    502,
                    "empty_answer",
                    f"The model returned nothing after reading group {number} of {total}. Try again or choose "
                    "another model.",
                )
            if has_hit_output_limit(message):
                result.warnings.append(
                    f"The answer reached the model's output limit after group {number}; later groups revised a "
                    "shortened answer."
                )
            draft = text
            continue
        final: AIMessageChunk | None = None
        parts: list[str] = []
        with reporting_model_errors(spec.label, spec.provider):
            async for chunk in chain.astream(inputs, config=run_config):
                final = chunk if final is None else final + chunk
                text = get_message_text(chunk)
                if text:
                    parts.append(text)
                    yield {"type": "token", "text": text}
        result.answer = "".join(parts)
        result.usage = result.usage + get_usage(final, prompt_chars=prompt_chars)
        result.is_cut_off = final is not None and has_hit_output_limit(final)
        result.last_messages = GROUP_PROMPT.format_messages(**inputs)
    result.seconds = time.monotonic() - started
