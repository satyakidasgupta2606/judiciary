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
from app.llm.errors import is_provider_unreachable
from app.llm.models import ModelSpec
from app.llm.output import get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import CHAT_PROMPT, SYSTEM_PROMPT
from app.rag.context import build_sources, format_sources, select_hits
from app.rag.rerank import Reranker
from app.rag.retrieval import retrieve_passages
from app.repositories.base import decode_cursor, encode_cursor, get_utc_now
from app.repositories.threads import ThreadRepository, build_thread_id
from app.schemas.chat import SourceRead, TurnCreate, TurnRead
from app.schemas.common import Page
from app.services.billing import BillingService
from app.services.cases import format_case_block
from app.services.documents import DocumentService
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
    )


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

    async def delete_turn(self, turn_id: str) -> None:
        await self.get_turn(turn_id)
        await self.threads.delete_turn(self.thread_id, turn_id)

    async def delete_all_turns(self) -> int:
        return await self.threads.delete_all_turns(self.thread_id)

    # ---- streaming ---------------------------------------------------------------------

    async def prepare_stream(self, body: TurnCreate) -> StreamPlan:
        """Validate everything that can fail before the stream starts, so these
        errors are real HTTP errors rather than in-stream events."""
        await BillingService(self.services, self.user.id).ensure_can_spend()

        folders = await DocumentService(self.services, self.case, self.user).list_folder_names()
        unknown = [category for category in body.categories if category not in folders]
        if unknown:
            raise AppError(422, "unknown_category", f"This case has no folder named: {', '.join(unknown)}.")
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
        max_output_tokens = await models.get_max_output_tokens(spec, body.max_output_tokens)
        model = self.services.model_factory(
            spec,
            max_tokens=max_output_tokens,
            temperature=config.CHAT_TEMPERATURE,
            thinking_level=body.thinking_level,
        )
        return StreamPlan(model, spec, reranker, max_output_tokens)

    async def _load_history(self) -> list[BaseMessage]:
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
        created_at = get_utc_now()
        model, spec = plan.model, plan.spec
        try:
            yield format_sse({"type": "status", "stage": "retrieving"})
            result = await retrieve_passages(
                self.services.vector_store,
                self.case.prefix,
                list(dict.fromkeys(body.categories)),
                body.question,
                passage_count=body.chunk_count,
                reranker=plan.reranker,
            )
            billing = BillingService(self.services, self.user.id)
            if result.embedded_query:
                await billing.charge_embedding(
                    [result.embedded_query], kind="query_embedding", duration_seconds=result.search_seconds
                )
            if plan.reranker is not None:
                await billing.charge(
                    model_id=plan.reranker.model_id,
                    model_label=plan.reranker.label,
                    kind="rerank",
                    usage=result.rerank_usage,
                    search_count=result.rerank_search_count,
                    duration_seconds=result.rerank_seconds,
                )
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
            await self.threads.create_turn(self.thread_id, body.turn_id.hex, turn)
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
