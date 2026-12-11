"""Search -> de-duplicate -> (MMR) -> rerank -> keep the best N (LangChain §5.11, §5.15.4).

With search_type "mmr" a wider pool is searched and MMR picks varied passages from it
(the N kept, or the pool a reranker then chooses from).

The context budget (`select_hits`) runs after this, on the passages it returns.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field, replace
from typing import Any

from app import config
from app.llm.output import Usage
from app.rag.context import remove_duplicates
from app.rag.mmr import select_mmr, to_lambda_mult
from app.rag.rerank import Reranker
from app.rag.vector_store import Hit, VectorStore


def pool_size(n: int, multiplier: int, lowest: int, highest: int) -> int:
    """Candidates to fetch so that N can be chosen from them: N x multiplier, within limits,
    never below N (LangChain §5.11 "Retrieval settings")."""
    return max(n, min(highest, max(lowest, n * multiplier)))


@dataclass
class RetrievalSettings:
    """What retrieval actually did, saved with each answer so results can be compared and
    reproduced (§5.11): N, the search type, MMR's variety, and the pool sizes."""

    chunk_count: int  # N: passages kept for the prompt
    search_type: str
    mmr_variety: int | None  # percent; None unless MMR
    searched_count: int  # candidates fetched from the indexes
    rerank_pool_count: int | None  # passages the reranker chose from; None without one

    def to_record(self) -> dict[str, int | str | None]:
        return {
            "chunk_count": self.chunk_count,
            "search_type": self.search_type,
            "mmr_variety": self.mmr_variety,
            "searched_count": self.searched_count,
            "rerank_pool_count": self.rerank_pool_count,
        }


@dataclass
class Retrieval:
    hits: list[Hit]  # best first, at most the passage count asked for
    warnings: list[str] = field(default_factory=list)
    rerank_usage: Usage | None = None  # tokens an LLM reranker used
    rerank_search_count: int = 0  # searches a per-search reranker was billed for
    embedded_query: str | None = None  # the text embedded to search, for its embedding cost
    search_seconds: float | None = None  # embedding the query and searching the indexes
    rerank_seconds: float | None = None
    settings: RetrievalSettings | None = None
    # Every passage the search found (best first, duplicates removed), each with its similarity,
    # MMR pick and rerank score where those ran: the Passages view of the answer.
    pool: list[Hit] = field(default_factory=list)
    rank_warning: str | None = None  # why ranking failed and search order was kept


def passage_key(hit: Hit) -> tuple[str, str]:
    return hit.document_id, hit.text[:200]


def mark_pool(searched: list[Hit], *steps: list[Hit]) -> list[Hit]:
    """The searched passages, each carrying what later steps (MMR, reranking) set on it."""
    marks: dict[tuple[str, str], dict[str, Any]] = {}
    for step in steps:
        for hit in step:
            mark = marks.setdefault(passage_key(hit), {})
            if hit.mmr_order is not None:
                mark["mmr_order"] = hit.mmr_order
            if hit.rerank_score is not None:
                mark["rerank_score"] = hit.rerank_score
    return [replace(hit, vector=None, **marks.get(passage_key(hit), {})) for hit in searched]


async def retrieve_passages(
    vector_store: VectorStore,
    prefix: str,
    categories: list[str],
    query: str,
    *,
    passage_count: int,
    reranker: Reranker | None,
    search_type: str = config.RETRIEVAL_SEARCH_DEFAULT,
    mmr_variety: int = config.MMR_VARIETY_DEFAULT_PCT,
    document_ids: set[str] | None = None,
) -> Retrieval:
    """N = passage_count. With a reranker, retrieval hands it a pool; without one, it picks N
    itself. With MMR, MMR first picks that many varied passages from its wider pool (fetch_k)."""
    if search_type not in config.RETRIEVAL_SEARCH_TYPES:
        raise ValueError(f"Unknown search type: {search_type}")
    low, high = config.CHUNK_COUNT_RANGE
    passage_count = min(max(passage_count, low), high)  # never trust N from outside
    fetch_count = (
        pool_size(
            passage_count,
            config.RERANK_FETCH_MULTIPLIER,
            config.RERANK_FETCH_MIN_COUNT,
            config.RERANK_FETCH_MAX_COUNT,
        )
        if reranker is not None
        else passage_count
    )
    is_mmr = search_type == "mmr"
    search_count = (
        pool_size(fetch_count, config.MMR_FETCH_MULTIPLIER, config.MMR_FETCH_MIN_COUNT, config.MMR_FETCH_MAX_COUNT)
        if is_mmr
        else fetch_count
    )
    settings = RetrievalSettings(
        chunk_count=passage_count,
        search_type=search_type,
        mmr_variety=mmr_variety if is_mmr else None,
        searched_count=search_count,
        rerank_pool_count=fetch_count if reranker is not None else None,
    )
    started = time.monotonic()
    found = await vector_store.search(
        prefix,
        categories,
        query,
        top_k_per_category=search_count,
        top_k_overall=search_count,
        with_vectors=is_mmr,
        document_ids=document_ids,
    )
    candidates = remove_duplicates(found.hits)  # rerankers charge per passage or token
    searched = candidates
    if is_mmr and found.query_vector is not None:
        candidates = select_mmr(found.query_vector, candidates, fetch_count, lambda_mult=to_lambda_mult(mmr_variety))
    search_seconds = time.monotonic() - started
    if reranker is None:
        return Retrieval(
            candidates[:passage_count],
            found.warnings,
            embedded_query=found.embedded_query,
            search_seconds=search_seconds,
            settings=settings,
            pool=mark_pool(searched, candidates),
        )
    started = time.monotonic()
    ranked = await reranker.rerank(query, candidates, passage_count)
    warnings = found.warnings + ([ranked.warning] if ranked.warning else [])
    return Retrieval(
        ranked.hits,
        warnings,
        ranked.usage,
        ranked.search_count,
        found.embedded_query,
        search_seconds=search_seconds,
        rerank_seconds=time.monotonic() - started,
        settings=settings,
        pool=mark_pool(searched, candidates, ranked.scored or ranked.hits),
        rank_warning=ranked.warning,
    )
