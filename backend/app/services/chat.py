"""Ask the Assistant: retrieval-grounded, multi-turn chat streamed over SSE.

Chain (LCEL):  CHAT_PROMPT | chat model
  - system:  fixed judge persona + court-order format (cacheable prefix)
  - history: prior turns as plain Human/AI messages, trimmed to a token budget
  - human:   case details + retrieved context (<documents>) + the judge's question

One thread per (user, case). Turns are stored only when the answer finishes,
so a failed or abandoned answer leaves no half-written turn.
"""

from __future__ import annotations

import contextlib
import logging
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any

from fastapi import Request
from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, HumanMessage
from langchain_core.messages.utils import count_tokens_approximately, trim_messages

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.infra.container import Services
from app.llm.errors import is_provider_unreachable, reporting_model_errors
from app.llm.models import ModelSpec
from app.llm.output import get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import CHAT_PROMPT, SYSTEM_PROMPT
from app.rag.context import Source, build_sources, format_sources, select_hits
from app.rag.rerank import Reranker
from app.rag.retrieval import Retrieval
from app.repositories.base import decode_cursor, encode_cursor, get_utc_now
from app.repositories.threads import ThreadRepository, build_thread_id
from app.schemas.chat import RetrievalUsed, SourceRead, TurnCreate, TurnPassagesRead, TurnPromptRead, TurnRead
from app.schemas.common import Page
from app.services.answer_material import check_summaries, gather_answer_material
from app.services.billing import BillingService
from app.services.cases import format_case_block
from app.services.documents import DocumentService
from app.services.group_answer import DocumentGroups, GroupAnswer, answer_in_groups, gather_document_groups
from app.services.models import ModelService
from app.services.sse import format_sse

logger = logging.getLogger(__name__)


@dataclass
class StreamPlan:
    """Everything checked and built before the stream starts (so failures are real HTTP errors)."""

    model: Any
    spec: ModelSpec
    reranker: Reranker | None
    max_output_tokens: int
    document_groups: DocumentGroups | None = None  # material "documents": whole documents in groups


def to_turn_read(record: dict[str, Any]) -> TurnRead:
    return TurnRead(
        id=record["id"],
        question=record.get("question", ""),
        answer=record.get("answer", ""),
        model_id=record.get("model_id"),
        model_label=record.get("model_label"),
        created_at=record.get("created_at") or "",
        answered_at=record.get("answered_at"),
        is_cut_off=bool(record.get("is_cut_off")),
        sources=[SourceRead(**source) for source in record.get("sources") or []],
        has_prompt=bool(record.get("has_prompt")),
        has_passages=bool(record.get("has_passages")),
        retrieval=RetrievalUsed(**record["retrieval"]) if record.get("retrieval") else None,
    )


def build_passages_record(result: Retrieval, sources: list[Source], used: dict[str, Any]) -> dict[str, Any]:
    """Every passage found, in search order, each with its scores and its [n] if it was sent.
    When everything was sent (no search), the sent documents are the passages."""
    cited = {(source.filename, source.text[:200]): source.citation_number for source in sources}
    found = result.pool or result.hits
    items = [
        {
            "position": position,
            "category": hit.category,
            "filename": hit.filename,
            "text": hit.text.strip()[: config.TURN_PASSAGE_MAX_CHARS],
            "similarity": None if hit.similarity is None else round(hit.similarity, 4),
            "mmr_order": hit.mmr_order,
            "rerank_score": None if hit.rerank_score is None else round(hit.rerank_score, 4),
            "citation_number": cited.get((hit.filename, hit.text.strip()[:200])),
        }
        for position, hit in enumerate(found[: config.TURN_PASSAGES_MAX_COUNT], 1)
    ]
    return {
        "search_type": used.get("search_type"),
        "mmr_variety": used.get("mmr_variety"),
        "rerank_model_label": used.get("rerank_model_label"),
        "material_sent": used.get("material_sent", "search"),
        "rank_warning": result.rank_warning,
        "items": items,
    }


def build_prompt_record(messages: list[BaseMessage], max_chars: int = config.TURN_PROMPT_MAX_CHARS) -> dict[str, Any]:
    """The prompt as sent, cut to `max_chars` by shortening its longest message (the one holding
    the retrieved passages or the document) so it fits in storage."""
    stored = [{"role": message.type, "content": get_message_text(message)} for message in messages]
    excess = sum(len(message["content"]) for message in stored) - max_chars
    if excess > 0:
        longest = max(stored, key=lambda message: len(message["content"]))
        longest["content"] = longest["content"][: max(len(longest["content"]) - excess, 0)] + (
            "\n… [cut here: the rest was too long to keep]"
        )
    return {"messages": stored, "is_truncated": excess > 0}


def _build_error_event(error: Exception) -> dict[str, Any]:
    """The SSE error event for a failure after the stream started (the status is already 200).

    Known failures keep their code; a provider that timed out or dropped the connection is
    `model_unavailable` (LangChain §11.3: an upstream failure); anything else is our bug,
    logged by the caller and sent as `stream_failed` (React + FastAPI §13).
    """
    if isinstance(error, AppError) and isinstance(error.detail, dict):
        return {
            "type": "error",
            "code": error.detail.get("code", "stream_failed"),
            "message": error.detail.get("message", ""),
        }
    if is_provider_unreachable(error):
        return {
            "type": "error",
            "code": "model_unavailable",
            "message": "The AI service did not respond. Please try again.",
        }
    return {"type": "error", "code": "stream_failed", "message": "The answer stopped unexpectedly. Please try again."}


class ChatService:
    def __init__(self, services: Services, case: CaseContext, user: User) -> None:
        self.services = services
        self.case = case
        self.user = user
        self.threads = ThreadRepository(services.db)
        self.thread_id = build_thread_id(user.id, case.id)

    # ---- thread ---------------------------------------------------------------------

    async def ensure_thread(self) -> None:
        """Create the thread document on first use."""
        if await self.threads.get_thread(self.thread_id) is not None:
            return
        await self.threads.save_thread(
            self.thread_id,
            {
                "user_id": self.user.id,
                "case_id": self.case.id,
                "case_number": self.case.case_number,
                "created_at": get_utc_now(),
                "updated_at": get_utc_now(),
            },
        )

    # ---- reads / deletes -------------------------------------------------------------

    async def list_turns(self, limit: int, cursor: str | None) -> Page[TurnRead]:
        """Newest turns first; `cursor` loads older ones."""
        await self.ensure_thread()
        records = await self.threads.list_recent_turns(self.thread_id, limit=limit + 1, before=decode_cursor(cursor))
        items = records[:limit]
        next_cursor = encode_cursor(items[-1]["created_at"]) if len(records) > limit else None
        return Page[TurnRead](items=[to_turn_read(record) for record in items], next_cursor=next_cursor)

    async def get_turn(self, turn_id: str) -> TurnRead:
        record = await self.threads.get_turn(self.thread_id, turn_id)
        if record is None:
            raise AppError(404, "turn_not_found", "Question not found.")
        return to_turn_read(record)

    async def get_prompt(self, turn_id: str) -> TurnPromptRead:
        await self.get_turn(turn_id)
        record = await self.threads.get_prompt(self.thread_id, turn_id)
        if record is None:
            raise AppError(
                404,
                "prompt_not_saved",
                "The prompt wasn't kept for this answer: it was asked before prompts were saved.",
            )
        return TurnPromptRead.model_validate(record)

    async def get_passages(self, turn_id: str) -> TurnPassagesRead:
        await self.get_turn(turn_id)
        record = await self.threads.get_passages(self.thread_id, turn_id)
        if record is None:
            raise AppError(
                404, "passages_not_saved", "The passages weren't kept for this answer: it was asked before Dec 8, 2026."
            )
        return TurnPassagesRead.model_validate(record)

    async def delete_turn(self, turn_id: str) -> None:
        await self.get_turn(turn_id)
        await self.threads.delete_turn(self.thread_id, turn_id)

    # ---- streaming ---------------------------------------------------------------------

    async def prepare_stream(self, body: TurnCreate) -> StreamPlan:
        """Validate everything that can fail before the stream starts, so these
        errors are real HTTP errors rather than in-stream events."""
        await BillingService(self.services, self.user.id).ensure_can_spend()

        folders = await DocumentService(self.services, self.case, self.user).list_folder_names()
        unknown = [category for category in body.categories if category not in folders]
        if unknown:
            raise AppError(422, "unknown_category", f"This case has no folder named: {', '.join(unknown)}.")
        await check_summaries(self.services, self.case, self.user, list(body.categories), body)
        document_groups: DocumentGroups | None = None
        if body.material_mode == "documents":
            if len(set(body.categories)) != 1:
                raise AppError(
                    422,
                    "one_folder_only",
                    "Sending whole documents reads one folder at a time: choose just one folder.",
                )
            document_groups = await gather_document_groups(
                self.services, self.case, self.user, body.categories[0], body.document_source
            )
        spec = await ModelService(self.services).get_spec_with_level(body.model_id, body.thinking_level)
        await self.ensure_thread()
        if await self.threads.has_turn(self.thread_id, body.turn_id.hex):
            raise AppError(409, "duplicate_turn", "This question was already sent.")
        models = ModelService(self.services)
        reranker = (
            self.services.reranker_factory(await models.get_rerank_spec(body.rerank_model_id))
            if body.rerank_model_id
            else None
        )
        if document_groups is not None:  # each call may write the model's whole output limit
            max_output_tokens = await models.get_output_token_limit(spec) or config.DOCUMENTS_OUTPUT_LIMIT_FALLBACK
        else:
            max_output_tokens = await models.get_max_output_tokens(spec, body.max_output_tokens)
        model = self.services.model_factory(
            spec,
            max_tokens=max_output_tokens,
            temperature=config.CHAT_TEMPERATURE,
            thinking_level=body.thinking_level,
        )
        return StreamPlan(model, spec, None if document_groups else reranker, max_output_tokens, document_groups)

    async def _stream_group_answer(self, body: TurnCreate, plan: StreamPlan, request: Request) -> AsyncIterator[str]:
        """Whole documents, no search: the model reads one folder's documents group by group and
        revises its answer after each (see services/group_answer.py)."""
        created_at = get_utc_now()
        spec, material = plan.spec, plan.document_groups
        assert material is not None
        sources = [
            Source(document.citation_number, document.category, document.filename, 0.0, "")
            for document in material.documents
        ]
        result = GroupAnswer()
        try:
            yield format_sse(
                {"type": "sources", "sources": [source.__dict__ for source in sources], "warnings": material.warnings}
            )
            run_config = {
                "run_name": "chat_turn_groups",
                "tags": ["chat", "documents", spec.id],
                "metadata": {"user_id": self.user.id, "case_id": self.case.id, "model_id": spec.id},
            }
            steps = answer_in_groups(
                plan.model,
                spec,
                material,
                question=body.question,
                case_block=format_case_block(self.case.record),
                history=await self._load_history(),
                result=result,
                run_config=run_config,
            )
            async with contextlib.aclosing(steps) as events:
                async for event in events:
                    if event["type"] == "reading":
                        yield format_sse(
                            {
                                "type": "status",
                                "stage": "reading",
                                "group": event["group"],
                                "group_count": event["group_count"],
                            }
                        )
                    else:
                        yield format_sse({"type": "token", "text": event["text"]})
                    if await request.is_disconnected():  # client left: stop reading (and paying)
                        logger.info("Client disconnected mid-answer", extra={"fields": {"case_id": self.case.id}})
                        return
            if not result.answer.strip():
                raise AppError(502, "empty_answer", "The model returned no answer. Try again or choose another model.")
            used = {
                "material_mode": "documents",
                "material_sent": "documents",
                "document_source": body.document_source,
                "document_count": len(material.documents),
                "group_count": len(material.groups),
                "material_chars": material.total_chars,
                "sent_chars": material.total_chars,
                "input_tokens": result.usage.input_tokens,
                "cached_tokens": result.usage.cached_tokens,
            }
            turn = {
                "user_id": self.user.id,
                "question": body.question,
                "answer": result.answer,
                "model_id": spec.id,
                "model_label": spec.label,
                "created_at": created_at,
                "answered_at": get_utc_now(),
                "is_cut_off": result.is_cut_off,
                "retrieval": used,
                "warnings": material.warnings + result.warnings,
                "sources": [
                    {
                        "citation_number": source.citation_number,
                        "category": source.category,
                        "filename": source.filename,
                        "score": source.score,
                    }
                    for source in sources
                ],
                "usage": {
                    "input_tokens": result.usage.input_tokens,
                    "output_tokens": result.usage.output_tokens,
                    "is_estimated": result.usage.is_estimated,
                },
                "has_prompt": True,  # the last group's prompt (with the answer so far)
                "has_passages": False,  # nothing was searched
            }
            await self.threads.create_turn(self.thread_id, body.turn_id.hex, turn)
            await self.threads.save_prompt(self.thread_id, body.turn_id.hex, build_prompt_record(result.last_messages))
            await self.threads.save_thread(self.thread_id, {"updated_at": turn["answered_at"]})
            await BillingService(self.services, self.user.id).charge(
                model_id=spec.id,
                model_label=spec.label,
                kind="chat",
                usage=result.usage,
                is_cut_off=result.is_cut_off,
                duration_seconds=result.seconds,
            )
            yield format_sse(
                {
                    "type": "done",
                    "turn": to_turn_read({**turn, "id": body.turn_id.hex}).model_dump(),
                    "output_limit_tokens": plan.max_output_tokens if result.is_cut_off else None,
                }
            )
        except Exception as error:
            if result.usage.input_tokens:  # the groups already read were paid for
                await BillingService(self.services, self.user.id).charge(
                    model_id=spec.id, model_label=spec.label, kind="chat", usage=result.usage
                )
            if not isinstance(error, AppError):
                logger.exception("Chat stream failed", extra={"fields": {"case_id": self.case.id}})
            yield format_sse(_build_error_event(error))

    async def _load_history(self) -> list[BaseMessage]:
        if config.CHAT_HISTORY_MAX_TURNS <= 0:  # earlier questions aren't sent
            return []
        records = await self.threads.list_recent_turns(self.thread_id, limit=config.CHAT_HISTORY_MAX_TURNS)
        messages: list[BaseMessage] = []
        for record in reversed(records):
            messages += [HumanMessage(record.get("question", "")), AIMessage(record.get("answer", ""))]
        # Keep the most recent turns within the budget; always start on a human turn.
        return trim_messages(
            messages,
            max_tokens=config.CHAT_HISTORY_MAX_TOKENS,
            strategy="last",
            token_counter=count_tokens_approximately,
            start_on="human",
        )

    async def stream_answer(self, body: TurnCreate, plan: StreamPlan, request: Request) -> AsyncIterator[str]:
        if plan.document_groups is not None:
            async for event in self._stream_group_answer(body, plan, request):
                yield event
            return
        created_at = get_utc_now()
        model, spec = plan.model, plan.spec
        try:
            yield format_sse({"type": "status", "stage": "retrieving"})
            gathered = await gather_answer_material(
                self.services,
                self.case,
                self.user,
                BillingService(self.services, self.user.id),
                body.question,
                list(body.categories),
                body,
                plan.reranker,
            )
            result, used = gathered.result, gathered.used
            sources = build_sources(select_hits(result.hits, max_chars=config.RAG_MAX_CONTEXT_CHARS))
            yield format_sse(
                {"type": "sources", "sources": [source.__dict__ for source in sources], "warnings": result.warnings}
            )

            inputs = {
                "history": await self._load_history(),
                "case_block": format_case_block(self.case.record),
                "context": format_sources(sources),
                "question": body.question,
            }
            prompt_chars = len(SYSTEM_PROMPT) + sum(len(str(value)) for value in inputs.values())
            run_config = {
                "run_name": "chat_turn",
                "tags": ["chat", spec.id],
                "metadata": {"user_id": self.user.id, "case_id": self.case.id, "model_id": spec.id},
            }

            yield format_sse({"type": "status", "stage": "generating"})
            generation_started = time.monotonic()
            final_chunk: AIMessageChunk | None = None
            parts: list[str] = []
            with reporting_model_errors(spec.label, spec.provider):
                async with contextlib.aclosing((CHAT_PROMPT | model).astream(inputs, config=run_config)) as chunks:
                    async for chunk in chunks:
                        final_chunk = chunk if final_chunk is None else final_chunk + chunk
                        text = get_message_text(chunk)
                        if text:
                            parts.append(text)
                            yield format_sse({"type": "token", "text": text})
                        if await request.is_disconnected():  # client left: stop paying for tokens
                            logger.info("Client disconnected mid-answer", extra={"fields": {"case_id": self.case.id}})
                            return

            answer = "".join(parts)
            is_cut_off = final_chunk is not None and has_hit_output_limit(final_chunk)
            if not answer.strip():
                raise AppError(
                    502,
                    "empty_answer",
                    "The model returned no answer"
                    + (" (it reached its output limit while thinking)." if is_cut_off else ".")
                    + " Try again or choose another model.",
                )
            usage = get_usage(final_chunk, prompt_chars=prompt_chars)
            generation_seconds = time.monotonic() - generation_started
            turn = {
                "user_id": self.user.id,
                "question": body.question,
                "answer": answer,
                "model_id": spec.id,
                "model_label": spec.label,
                "created_at": created_at,
                "answered_at": get_utc_now(),
                "is_cut_off": is_cut_off,
                "retrieval": used,
                "sources": [
                    {
                        "citation_number": source.citation_number,
                        "category": source.category,
                        "filename": source.filename,
                        "score": source.score,
                    }
                    for source in sources
                ],
                "usage": {
                    "input_tokens": usage.input_tokens,
                    "output_tokens": usage.output_tokens,
                    "is_estimated": usage.is_estimated,
                },
            }
            prompt = build_prompt_record(CHAT_PROMPT.format_messages(**inputs))
            turn["has_prompt"] = True
            turn["has_passages"] = True
            await self.threads.create_turn(self.thread_id, body.turn_id.hex, turn)
            await self.threads.save_prompt(self.thread_id, body.turn_id.hex, prompt)
            await self.threads.save_passages(
                self.thread_id, body.turn_id.hex, build_passages_record(result, sources, used)
            )
            await self.threads.save_thread(self.thread_id, {"updated_at": turn["answered_at"]})
            await BillingService(self.services, self.user.id).charge(
                model_id=spec.id,
                model_label=spec.label,
                kind="chat",
                usage=usage,
                is_cut_off=is_cut_off,
                duration_seconds=generation_seconds,
            )
            yield format_sse(
                {
                    "type": "done",
                    "turn": to_turn_read({**turn, "id": body.turn_id.hex}).model_dump(),
                    "output_limit_tokens": plan.max_output_tokens if is_cut_off else None,
                }
            )
        except Exception as error:
            if not isinstance(error, AppError):
                logger.exception("Chat stream failed", extra={"fields": {"case_id": self.case.id}})
            yield format_sse(_build_error_event(error))
