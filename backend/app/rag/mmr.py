"""Maximal marginal relevance (MMR): relevant passages that don't repeat each other.

The same selection as LangChain's `search_type="mmr"` (langchain_core.vectorstores.utils.
maximal_marginal_relevance), done here on the vectors FAISS already holds, so no extra
embedding is paid for. Vectors are L2-normalised, so a dot product is the cosine similarity.
"""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import numpy as np

from app.rag.vector_store import Hit


def to_lambda_mult(variety_percent: int) -> float:
    """Variety 0..100 (as shown in Retrieval settings) -> LangChain's lambda_mult 1..0."""
    return 1.0 - max(0, min(variety_percent, 100)) / 100


def select_mmr(query_vector: Any, hits: list[Hit], count: int, *, lambda_mult: float) -> list[Hit]:
    """Pick `count` hits one at a time, each maximising
    lambda_mult * similarity(question) - (1 - lambda_mult) * max similarity(hits already picked).
    lambda_mult 1 is plain similarity order; 0 is variety only. Returned in the order picked."""
    usable = [hit for hit in hits if hit.vector is not None]
    if count <= 0 or not usable:
        return []
    vectors = np.vstack([np.asarray(hit.vector, dtype=np.float32) for hit in usable])
    relevance = vectors @ np.asarray(query_vector, dtype=np.float32).reshape(-1)
    picked: list[int] = [int(np.argmax(relevance))]
    while len(picked) < min(count, len(usable)):
        redundancy = (vectors @ vectors[picked].T).max(axis=1)
        scores = lambda_mult * relevance - (1 - lambda_mult) * redundancy
        scores[picked] = -np.inf
        picked.append(int(np.argmax(scores)))
    return [replace(usable[index], mmr_order=order) for order, index in enumerate(picked, 1)]
