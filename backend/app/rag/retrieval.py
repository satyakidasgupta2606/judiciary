"""Search -> de-duplicate -> rerank -> keep the best N (LangChain §5.11, §5.15.4).

The context budget (`select_hits`) runs after this, on the passages it returns.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field

from app.llm.output import Usage
from app.rag.context import remove_duplicates
from app.rag.rerank import Reranker, get_fetch_count
from app.rag.vector_store import Hit, VectorStore


@dataclass
class Retrieval:
    hits: list[Hit]  # best first, at most the passage count asked for
    warnings: list[str] = field(default_factory=list)
    rerank_usage: Usage | None = None  # tokens an LLM reranker used
    rerank_search_count: int = 0  # searches a per-search reranker was billed for
    embedded_query: str | None = None  # the text embedded to search, for its embedding cost
    search_seconds: float | None = None  # embedding the query and searching the indexes
    rerank_seconds: float | None = None


async def retrieve_passages(
    vector_store: VectorStore,
    prefix: str,
    categories: list[str],
    query: str,
    *,
    passage_count: int,
    reranker: Reranker | None,
) -> Retrieval:
    fetch_count = get_fetch_count(passage_count, is_reranking=reranker is not None)
    started = time.monotonic()
    found = await vector_store.search(
        prefix, categories, query, top_k_per_category=fetch_count, top_k_overall=fetch_count
    )
    search_seconds = time.monotonic() - started
    candidates = remove_duplicates(found.hits)  # rerankers charge per passage or token
    if reranker is None:
        return Retrieval(
            candidates[:passage_count],
            found.warnings,
            embedded_query=found.embedded_query,
            search_seconds=search_seconds,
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
    )
