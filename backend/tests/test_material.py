from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.services.material import MaterialSummary, choose_material
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload
from tests.test_turns import build_turn, parse_events

BASE = f"/api/v1/cases/{CASE_ID}/turns"


@pytest.mark.parametrize(
    ("mode", "summary", "expected"),
    [
        ("auto", MaterialSummary(24_274, 3, 0), "all"),
        ("auto", MaterialSummary(25_000, 3, 0), "all"),  # "at most" 25,000
        ("auto", MaterialSummary(25_001, 3, 0), "search"),
        ("auto", MaterialSummary(1_000, 3, 1), "search"),  # a document of unknown size: don't risk it
        ("auto", MaterialSummary(0, 0, 0), "search"),  # nothing to send
        ("search", MaterialSummary(100, 1, 0), "search"),
        ("summaries", MaterialSummary(100, 1, 0), "summaries"),  # small or not: search the summaries
    ],
)
def test_choose_material(mode: str, summary: MaterialSummary, expected: str) -> None:
    assert choose_material(mode, summary) == expected


async def _proceedings(client: AsyncClient) -> int:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    material = (await client.get(f"{BASE}/material", params={"categories": ["court-proceedings"]})).json()
    return int(material["total_chars"])


async def test_material_endpoint_says_what_automatic_will_do(client: AsyncClient, case: dict[str, Any]) -> None:
    chars = await _proceedings(client)
    material = (await client.get(f"{BASE}/material", params={"categories": ["court-proceedings", "orders"]})).json()
    assert material == {
        "total_chars": chars,
        "document_count": 1,
        "uncounted_count": 0,
        "automatic_sends": "all",
        "send_all_under_chars": config.SEND_ALL_UNDER_CHARS,
        "send_all_max_chars": config.SEND_ALL_MAX_CHARS,
        "summary_count": 0,
        "unsummarized_count": 1,
    }
    assert 0 < chars <= config.SEND_ALL_UNDER_CHARS
    assert (await client.get(f"{BASE}/material")).status_code == 422  # folders are required


async def test_automatic_sends_small_material_whole_without_searching(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    chars = await _proceedings(client)
    response = await client.post(f"{BASE}/stream", json=build_turn(material_mode="auto"))
    events = parse_events(response.text)
    sources = next(event for event in events if event["type"] == "sources")["sources"]
    assert [source["filename"] for source in sources] == ["Day 1.pdf"]  # the whole document, once
    assert "Paragraph 39" in sources[0]["text"] and "Paragraph 0:" in sources[0]["text"]
    used = events[-1]["turn"]["retrieval"]
    assert used["material_mode"] == "auto" and used["material_sent"] == "all"
    assert used["material_chars"] == chars and used["sent_chars"] == chars
    assert used["chunk_count"] is None and used["searched_count"] is None  # no search
    kinds = [call["kind"] for call in (await client.get("/api/v1/me/usage")).json()["recent_calls"]]
    assert "query_embedding" not in kinds  # nothing searched, nothing embedded


async def test_automatic_searches_large_material(
    client: AsyncClient, case: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    await _proceedings(client)
    monkeypatch.setattr(config, "SEND_ALL_UNDER_CHARS", 100)  # the document is now "large"
    response = await client.post(f"{BASE}/stream", json=build_turn(material_mode="auto", chunk_count=4))
    used = parse_events(response.text)[-1]["turn"]["retrieval"]
    assert used["material_sent"] == "search" and used["chunk_count"] == 4 and used["search_type"] == "similarity"


async def test_send_everything_cuts_at_the_limit_and_says_so(
    client: AsyncClient, case: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    await _proceedings(client)
    monkeypatch.setattr(config, "SEND_ALL_MAX_CHARS", 300)
    response = await client.post(f"{BASE}/stream", json=build_turn(material_mode="auto"))
    events = parse_events(response.text)
    sources_event = next(event for event in events if event["type"] == "sources")
    assert len(sources_event["sources"][0]["text"]) == 300
    assert any("cut after 300 characters" in warning for warning in sources_event["warnings"])
    used = events[-1]["turn"]["retrieval"]
    assert used["material_sent"] == "all" and used["sent_chars"] == 300
    for dropped in ("everything", "all"):  # "Always send everything" is gone
        assert (await client.post(f"{BASE}/stream", json=build_turn(material_mode=dropped))).status_code == 422


async def _save_summary(client: AsyncClient, filename: str, text: str) -> None:
    body = {"summary": text, "model_label": "Gemini", "chunk_size_chars": 500, "chunk_overlap_chars": 0}
    saved = await client.post(f"/api/v1/cases/{CASE_ID}/documents/court-proceedings/{filename}/summary/save", json=body)
    assert saved.status_code == 202, saved.json()
    await wait_job(client, saved.json()["job"]["id"])


async def test_search_from_summaries_searches_only_the_saved_summaries(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    await _proceedings(client)
    other = await upload(client, "court-proceedings", "Day 2.pdf", PROCEEDING_LINES)
    await wait_job(client, other["job"]["id"])
    await _save_summary(client, "Day 1.pdf", "Summary: the Commission's revision of the Bihar electoral rolls.")

    response = await client.post(f"{BASE}/stream", json=build_turn(material_mode="summaries", chunk_count=4))
    events = parse_events(response.text)
    sources_event = next(event for event in events if event["type"] == "sources")
    assert {source["filename"] for source in sources_event["sources"]} == {"Day 1 - Summary.txt"}
    assert sources_event["warnings"][0] == (
        "1 document(s) have no saved summary, so they weren't searched: Day 2.pdf."
    )  # Day 1.pdf has one, and the summary itself isn't "missing"
    material = (await client.get(f"{BASE}/material", params={"categories": ["court-proceedings"]})).json()
    assert (material["summary_count"], material["unsummarized_count"]) == (1, 1)
    used = events[-1]["turn"]["retrieval"]
    assert used["material_mode"] == "summaries" and used["material_sent"] == "summaries"
    assert used["summary_count"] == 1 and used["chunk_count"] == 4


async def test_search_from_summaries_needs_a_saved_summary(client: AsyncClient, case: dict[str, Any]) -> None:
    await _proceedings(client)
    response = await client.post(f"{BASE}/stream", json=build_turn(material_mode="summaries"))
    assert response.status_code == 422 and response.json()["code"] == "no_summaries"


async def test_meta_gives_the_analysis_passage_count(client: AsyncClient) -> None:
    meta = (await client.get("/api/v1/meta")).json()
    assert meta["analysis_passage_count"] == config.ANALYSIS_PASSAGE_COUNT


async def test_embedding_reports_progress_batch_by_batch(tmp_path: Any, monkeypatch: pytest.MonkeyPatch) -> None:
    """The Documents page shows "50/60" while a document embeds (EMBED_PROGRESS_BATCH_SIZE at a time)."""
    from app.infra.blob_store import LocalBlobStore
    from app.rag.vector_store import VectorStore
    from tests.fakes import FakeEmbedder, FakeEmbedderProvider

    monkeypatch.setattr(config, "EMBED_PROGRESS_BATCH_SIZE", 25)
    embedder = FakeEmbedder(16)
    store = VectorStore(LocalBlobStore(tmp_path), FakeEmbedderProvider(embedder), dimensions=16)
    seen: list[tuple[int, int]] = []

    async def record(done: int, total: int) -> None:
        seen.append((done, total))

    chunks = [f"chunk {number} about the revision" for number in range(60)]
    count = await store.upsert_document(
        "C/S", "orders", document_id="1", filename="a.pdf", chunks=chunks, on_progress=record
    )
    assert count == 60 and seen == [(25, 60), (50, 60), (60, 60)]
    assert embedder.document_calls == 3
    assert (await store.load("C/S", "orders")).size == 60  # all chunks indexed once, at the end
