from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
from httpx import AsyncClient

from app import config
from app.infra.blob_store import LocalBlobStore
from app.rag.mmr import select_mmr, to_lambda_mult
from app.rag.retrieval import pool_size, retrieve_passages
from app.rag.vector_store import Hit, VectorStore
from tests.conftest import CASE_ID, wait_job
from tests.fakes import FakeEmbedder, FakeEmbedderProvider
from tests.test_documents import PROCEEDING_LINES, upload
from tests.test_turns import build_turn, parse_events


def _unit(*values: float) -> np.ndarray:
    vector = np.array(values, dtype=np.float32)
    return vector / np.linalg.norm(vector)


QUESTION = _unit(1, 0, 0)
# Two near-copies of the best passage, and one a little less relevant but saying something else.
NEAR_COPIES = [
    Hit("orders", "a.pdf", "a", "first", 0.95, _unit(0.95, 0.31, 0)),
    Hit("orders", "a.pdf", "a", "repeat", 0.94, _unit(0.94, 0.34, 0)),
    Hit("petition", "b.pdf", "b", "other", 0.80, _unit(0.80, -0.20, 0.57)),
]


def test_to_lambda_mult_maps_variety_to_langchain_lambda() -> None:
    assert [to_lambda_mult(variety) for variety in (0, 50, 100, 150)] == [1.0, 0.5, 0.0, 0.0]


def test_select_mmr_without_variety_keeps_similarity_order() -> None:
    picked = select_mmr(QUESTION, NEAR_COPIES, 2, lambda_mult=1.0)
    assert [hit.text for hit in picked] == ["first", "repeat"]


def test_select_mmr_with_variety_skips_the_near_copy() -> None:
    picked = select_mmr(QUESTION, NEAR_COPIES, 2, lambda_mult=0.5)
    assert [hit.text for hit in picked] == ["first", "other"]
    assert select_mmr(QUESTION, NEAR_COPIES, 10, lambda_mult=0.5)[-1].text == "repeat"  # never more than given
    assert select_mmr(QUESTION, [], 3, lambda_mult=0.5) == []


@pytest.mark.parametrize(("keep", "expected"), [(4, 20), (8, 32), (200, 400), (300, 400)])
def test_mmr_pool_size_searches_a_wider_pool(keep: int, expected: int) -> None:
    pool = pool_size(keep, config.MMR_FETCH_MULTIPLIER, config.MMR_FETCH_MIN_COUNT, config.MMR_FETCH_MAX_COUNT)
    assert pool == max(expected, keep)


async def test_retrieve_with_mmr_draws_on_more_documents(tmp_path: Path) -> None:
    store = VectorStore(LocalBlobStore(tmp_path), FakeEmbedderProvider(FakeEmbedder(64)), dimensions=64)
    repeats = [
        f"{word} aadhaar proof of identity for voters" for word in ("first", "second", "third", "fourth", "fifth")
    ]
    await store.upsert_document("C/S", "orders", document_id="1", filename="order.pdf", chunks=repeats)
    await store.upsert_document(
        "C/S", "petition", document_id="2", filename="petition.pdf", chunks=["aadhaar excluded arbitrary article"]
    )
    question = "aadhaar proof of identity"

    similar = await retrieve_passages(store, "C/S", ["orders", "petition"], question, passage_count=4, reranker=None)
    assert {hit.filename for hit in similar.hits} == {"order.pdf"}  # four near-repeats

    varied = await retrieve_passages(
        store,
        "C/S",
        ["orders", "petition"],
        question,
        passage_count=4,
        reranker=None,
        search_type="mmr",
        mmr_variety=70,
    )
    assert [hit.filename for hit in varied.hits[:2]] == ["order.pdf", "petition.pdf"]  # the other document, early
    assert varied.embedded_query == question  # one query embedding, as with similarity
    clamped = await retrieve_passages(store, "C/S", ["orders"], question, passage_count=1, reranker=None)
    assert clamped.settings is not None and clamped.settings.chunk_count == 4  # N clamped to its range (§5.11)
    with pytest.raises(ValueError, match="Unknown search type"):
        await retrieve_passages(store, "C/S", ["orders"], question, passage_count=4, reranker=None, search_type="x")


async def test_stream_turn_with_mmr_answers_and_bad_search_type_is_422(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    base = f"/api/v1/cases/{CASE_ID}/turns/stream"
    response = await client.post(base, json=build_turn(chunk_count=4, search_type="mmr", mmr_variety=60))
    events = parse_events(response.text)
    assert events[-1]["type"] == "done"
    assert next(event for event in events if event["type"] == "sources")["sources"]
    # The settings used are saved with the answer (§5.11): 4 kept, MMR's pool max(20, 4 x 4) = 20.
    used = events[-1]["turn"]["retrieval"]
    assert used == {
        "material_mode": "search",
        "material_sent": "search",
        "material_chars": used["material_chars"],
        "sent_chars": None,
        "chunk_count": 4,
        "search_type": "mmr",
        "mmr_variety": 60,
        "rerank_model_id": None,
        "rerank_model_label": None,
        "searched_count": 20,
        "rerank_pool_count": None,
        "summary_count": None,
        "document_source": None,
        "document_count": None,
        "group_count": None,
        "input_tokens": None,
        "cached_tokens": None,
    }
    listed = (await client.get(f"/api/v1/cases/{CASE_ID}/turns?limit=5")).json()["items"][0]
    assert listed["retrieval"] == used
    assert (await client.post(base, json=build_turn(search_type="mmr", mmr_variety=101))).status_code == 422
    assert (await client.post(base, json=build_turn(search_type="threshold"))).status_code == 422
    meta = (await client.get("/api/v1/meta")).json()
    assert meta["mmr_variety"] == {"min": 0, "max": 100, "default": 50}
