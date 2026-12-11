"""Rerankers (LangChain §5.15.4): reorder the passages vector search found, best first.

Two kinds, both chosen from the model master (model type "rerank", shown as Rank):

* a hosted reranker, Cohere (`cohere:rerank-v3.5`), through `langchain-cohere`;
* a chat model that grades the passages (`google_genai:gemini-2.5-flash-lite`, …) with
  structured output.

A reranker never fails the request: on any error the passages keep their similarity order
and the caller gets a warning to show.
"""

from __future__ import annotations

import asyncio
import logging
import math
from collections.abc import Callable
from dataclasses import dataclass, field, replace
from typing import Any, Protocol

import cohere
from langchain_cohere import CohereRerank
from langchain_core.documents import Document
from pydantic import BaseModel, Field

from app import config
from app.llm.errors import describe_model_error
from app.llm.models import ModelFactory, ModelSpec, choose_background_level, get_api_key
from app.llm.output import Usage, estimate_tokens, get_usage
from app.llm.prompts import RERANK_PROMPT
from app.rag.vector_store import Hit

logger = logging.getLogger(__name__)


@dataclass
class RerankResult:
    hits: list[Hit]  # best first; `score` is the reranker's relevance score
    warning: str | None = None  # set when the reranker failed and search order was kept
    usage: Usage | None = None  # tokens an LLM grader used (None: nothing to meter)
    search_count: int = 0  # searches a per-search reranker was billed for
    scored: list[Hit] = field(default_factory=list)  # every passage the reranker scored (for Passages)


class Reranker(Protocol):
    label: str
    model_id: str  # the Rank model in the model master (its price)

    async def rerank(self, question: str, hits: list[Hit], top_n: int) -> RerankResult: ...


RerankerFactory = Callable[[ModelSpec], Reranker]


def keep_search_order(hits: list[Hit], top_n: int, label: str, reason: str | None = None) -> RerankResult:
    """The fallback: similarity order, with a warning the user sees saying why ranking failed."""
    warning = (
        f"Ranking failed: {reason} Passages were kept in search order."
        if reason
        else f"Ranking with {label} failed, so passages were kept in search order."
    )
    return RerankResult(hits[:top_n], warning=warning)


class CohereReranker:
    """Cohere Rerank through langchain-cohere, with an explicit timeout."""

    def __init__(self, spec: ModelSpec) -> None:
        self.label = spec.label
        self.model_id = spec.id
        self._model = spec.model
        # get_api_key raises 503 model_not_configured now, before any stream starts.
        self._client = cohere.ClientV2(api_key=get_api_key(spec.provider), timeout=config.RERANK_TIMEOUT_SECONDS)

    async def rerank(self, question: str, hits: list[Hit], top_n: int) -> RerankResult:
        if not hits:
            return RerankResult([])
        documents = [
            Document(page_content=hit.text[: config.RERANK_PASSAGE_CHARS], metadata={"position": position})
            for position, hit in enumerate(hits)
        ]
        try:
            reranker = CohereRerank(client=self._client, model=self._model, top_n=top_n)
            ranked = await reranker.acompress_documents(documents=documents, query=question)
        except Exception as error:
            logger.warning("Cohere rerank failed; kept similarity order", exc_info=True)
            return keep_search_order(hits, top_n, self.label, describe_model_error(error, self.label, "cohere")[1])
        return RerankResult(
            [
                replace(
                    hits[document.metadata["position"]],
                    score=float(document.metadata["relevance_score"]),
                    rerank_score=float(document.metadata["relevance_score"]),
                )
                for document in ranked
            ],
            search_count=count_cohere_searches(question, [document.page_content for document in documents]),
        )


def count_cohere_searches(question: str, passages: list[str]) -> int:
    """Searches Cohere bills: one per 100 documents, where a passage longer than 500 tokens
    (question included) counts as one document per 500 tokens."""
    question_tokens = estimate_tokens(question)
    documents = sum(
        math.ceil((question_tokens + estimate_tokens(passage)) / config.COHERE_TOKENS_PER_DOCUMENT)
        for passage in passages
    )
    return math.ceil(documents / config.COHERE_DOCUMENTS_PER_SEARCH)


class PassageScores(BaseModel):
    scores: list[float] = Field(description="Relevance of each passage to the question, 0 to 1, in the order given")


class LlmReranker:
    """A chat model grades passages in batches; thinking kept low (LangChain §9.7)."""

    def __init__(self, spec: ModelSpec, model_factory: ModelFactory) -> None:
        self.label = spec.label
        self.model_id = spec.id
        self._spec_id = spec.id
        self._provider = spec.provider
        model = model_factory(
            spec,
            max_tokens=config.RERANK_LLM_MAX_OUTPUT_TOKENS,
            temperature=config.RERANK_TEMPERATURE,
            thinking_level=choose_background_level(spec, config.RERANK_THINKING_LEVEL),
        )
        self._grader = RERANK_PROMPT | model.with_structured_output(PassageScores, include_raw=True)

    async def _grade(self, question: str, batch: list[Hit], limiter: asyncio.Semaphore) -> tuple[list[float], Usage]:
        passages = "\n\n".join(
            f"[{number}] {hit.text[: config.RERANK_PASSAGE_CHARS]}" for number, hit in enumerate(batch, 1)
        )
        inputs = {"question": question, "count": str(len(batch)), "passages": passages}
        async with limiter:
            output = await self._grader.ainvoke(
                inputs, config={"run_name": "rerank", "tags": ["rerank", self._spec_id]}
            )
        result: dict[str, Any] = output if isinstance(output, dict) else {}
        parsed = result.get("parsed")
        scores = parsed.scores if isinstance(parsed, PassageScores) else []
        usage = get_usage(result.get("raw"), prompt_chars=len(question) + len(passages))
        return scores, usage

    async def rerank(self, question: str, hits: list[Hit], top_n: int) -> RerankResult:
        if not hits:
            return RerankResult([])
        size = config.RERANK_LLM_BATCH_SIZE
        batches = [hits[start : start + size] for start in range(0, len(hits), size)]
        limiter = asyncio.Semaphore(config.RERANK_LLM_CONCURRENCY)
        try:
            graded = await asyncio.gather(*(self._grade(question, batch, limiter) for batch in batches))
        except Exception as error:
            logger.warning("LLM rerank failed; kept similarity order", exc_info=True)
            reason = describe_model_error(error, self.label, self._provider)[1]
            return keep_search_order(hits, top_n, self.label, reason)
        usage = sum((batch_usage for _, batch_usage in graded), Usage())
        scores = [score for batch_scores, _ in graded for score in batch_scores]
        if any(len(batch_scores) != len(batch) for (batch_scores, _), batch in zip(graded, batches, strict=True)):
            logger.warning("LLM rerank skipped or added passages; kept similarity order")
            reason = f"{self.label} skipped or added passages while grading them."
            return replace(keep_search_order(hits, top_n, self.label, reason), usage=usage)
        ranked = sorted(zip(scores, range(len(hits)), strict=True), key=lambda pair: (-pair[0], pair[1]))
        graded_hits = [replace(hits[position], score=score, rerank_score=score) for score, position in ranked]
        return RerankResult(graded_hits[:top_n], usage=usage, scored=graded_hits)


def build_reranker_factory(model_factory: ModelFactory) -> RerankerFactory:
    """Cohere for rerank-only providers, an LLM grader for every other provider."""

    def build(spec: ModelSpec) -> Reranker:
        if spec.provider in config.RERANK_ONLY_PROVIDERS:
            return CohereReranker(spec)
        return LlmReranker(spec, model_factory)

    return build
