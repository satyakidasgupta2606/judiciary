"""An embedding that fails part-way resumes from where it stopped: chunk vectors and pages read
are kept after each batch, and nothing is embedded, read or charged twice."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
from httpx import AsyncClient

from app import config
from app.infra.blob_store import LocalBlobStore
from app.rag.vector_store import VectorStore
from tests.conftest import CASE_ID, wait_job
from tests.fakes import FakeEmbedder, FakeEmbedderProvider
from tests.test_documents import clean
from tests.test_read_pages import AFFIDAVIT_LINES, PickyReader, add_read_pages_model, make_scanned_pdf

WORDS = ["alpha", "bravo", "charlie", "delta", "echo", "foxtrot", "golf", "hotel", "india", "juliet"]
CHUNKS = [f"{word} electoral rolls" for word in WORDS]


def has_checkpoint(root: Path) -> bool:
    return any(root.rglob("in-progress/*.npz"))


class FlakyEmbedder(FakeEmbedder):
    """Fails on the n-th call to embed_documents (1-based), like a rate limit part-way."""

    def __init__(self, fail_on_call: int | None, dim: int = 32) -> None:
        super().__init__(dim)
        self.fail_on_call = fail_on_call
        self.texts_seen: list[str] = []

    async def embed_documents(self, texts: list[str], *, title: str | None = None) -> np.ndarray:
        if self.fail_on_call is not None and self.document_calls + 1 == self.fail_on_call:
            self.document_calls += 1
            raise RuntimeError("429 RESOURCE_EXHAUSTED")
        self.texts_seen.extend(texts)
        return await super().embed_documents(texts, title=title)


async def test_an_interrupted_embedding_resumes_after_the_last_batch(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "EMBED_PROGRESS_BATCH_SIZE", 3)
    embedder = FlakyEmbedder(fail_on_call=3)  # batches: 0-2, 3-5 done; 6-8 fails
    store = VectorStore(LocalBlobStore(tmp_path), FakeEmbedderProvider(embedder), dimensions=32)
    with pytest.raises(RuntimeError):
        await store.upsert_document("C/S", "acts", document_id="1", filename="a.pdf", chunks=CHUNKS)
    assert embedder.texts_seen == CHUNKS[:6] and (await store.load("C/S", "acts")).size == 0
    assert has_checkpoint(tmp_path)  # the six vectors are kept

    embedder.fail_on_call = None
    embedder.texts_seen.clear()
    progress: list[tuple[int, int]] = []

    async def note(done: int, total: int) -> None:
        progress.append((done, total))

    count = await store.upsert_document(
        "C/S", "acts", document_id="1", filename="a.pdf", chunks=CHUNKS, on_progress=note
    )
    assert count == 10 and embedder.texts_seen == CHUNKS[6:]  # only the rest
    assert progress[0] == (6, 10) and progress[-1] == (10, 10)
    assert (await store.load("C/S", "acts")).size == 10
    assert not has_checkpoint(tmp_path)  # done: the checkpoint is gone
    hits = (await store.search("C/S", ["acts"], "hotel", top_k_per_category=1, top_k_overall=1)).hits
    assert hits[0].text == CHUNKS[7]  # resumed vectors line up with their chunks


async def test_different_chunks_start_over(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "EMBED_PROGRESS_BATCH_SIZE", 3)
    embedder = FlakyEmbedder(fail_on_call=2)
    store = VectorStore(LocalBlobStore(tmp_path), FakeEmbedderProvider(embedder), dimensions=32)
    with pytest.raises(RuntimeError):
        await store.upsert_document("C/S", "acts", document_id="1", filename="a.pdf", chunks=CHUNKS)
    embedder.fail_on_call = None
    embedder.texts_seen.clear()
    other = [chunk.upper() for chunk in CHUNKS]  # e.g. a new chunk size: the saved vectors don't fit
    await store.upsert_document("C/S", "acts", document_id="1", filename="a.pdf", chunks=other)
    assert embedder.texts_seen == other


async def test_a_failed_embedding_is_charged_for_what_it_did_and_resumed_from_there(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "EMBED_PROGRESS_BATCH_SIZE", 2)
    embedder = FlakyEmbedder(fail_on_call=3, dim=services.embedders.embedder.dim)
    services.embedders.embedder = embedder
    lines = [f"Paragraph {n}: the Commission published the draft roll on 1st August 2025." for n in range(30)]
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/documents",
        data={"category": "orders"},
        files={"file": ("Order.pdf", make_scanned_pdf(lines, 0), "application/pdf")},
    )
    assert response.status_code == 201, response.text
    await clean(client, "orders", "Order.pdf")
    chunking = {"chunk_size_chars": 200, "chunk_overlap_chars": 0}
    first = await client.post(f"/api/v1/cases/{CASE_ID}/documents/orders/Order.pdf/embedding", json=chunking)
    job = await wait_job(client, first.json()["id"])
    assert job["status"] == "error"
    first_run = list(embedder.texts_seen)
    assert len(first_run) == 4  # two batches done before the failure

    async def embedded_charges() -> list[int]:
        calls = (await client.get("/api/v1/me/usage")).json()["recent_calls"]
        return [call["input_tokens"] for call in calls if call["kind"] == "document_embedding"]

    assert len(await embedded_charges()) == 1  # what was embedded is charged

    embedder.fail_on_call = None
    embedder.texts_seen.clear()
    again = await client.post(f"/api/v1/cases/{CASE_ID}/documents/orders/Order.pdf/embedding", json=chunking)
    assert (await wait_job(client, again.json()["id"]))["status"] == "done"
    assert embedder.texts_seen and not set(embedder.texts_seen) & set(first_run)  # only the rest
    assert len(await embedded_charges()) == 2


class BrokenReader(PickyReader):
    """Fails (like a network error) when asked for one page: the cleaning stops part-way."""

    def __init__(self, broken_page: int | None) -> None:
        super().__init__(empty_pages=set())
        self.broken_page = broken_page

    def __call__(self, spec: Any, **kwargs: Any) -> Any:
        from langchain_core.runnables import RunnableLambda

        inner = super().__call__(spec, **kwargs)

        def reply(messages: list[Any]) -> Any:
            page = int(messages[-1].content[0]["text"].split()[1])
            if page == self.broken_page:
                self.pages_asked.append(page)
                raise RuntimeError("Connection reset by peer")
            return inner.invoke(messages)

        return RunnableLambda(reply)


async def test_pages_read_before_an_interrupted_cleaning_are_not_read_again(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    await add_read_pages_model(client)
    monkeypatch.setattr(config, "READ_PAGES_CONCURRENCY", 2)  # batches of 2 pages: 2-3, then 4-5
    reader = BrokenReader(broken_page=5)
    monkeypatch.setattr(services, "model_factory", reader)
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/documents",
        data={"category": "orders"},
        files={"file": ("Scan.pdf", make_scanned_pdf(AFFIDAVIT_LINES, 4), "application/pdf")},
    )
    assert response.status_code == 201
    cleaning = await client.post(f"/api/v1/cases/{CASE_ID}/documents/orders/Scan.pdf/cleaning", json={})
    assert (await wait_job(client, cleaning.json()["id"]))["status"] == "error"
    items = (await client.get(f"/api/v1/cases/{CASE_ID}/documents", params={"category": "orders"})).json()["items"]
    assert items[0]["cleaning_status"] == "not_done" and "Gemini 3.5 Flash Lite" in items[0]["cleaning_error"]

    reader.broken_page = None
    reader.pages_asked.clear()
    await clean(client, "orders", "Scan.pdf")
    # 2, 3 and 4 (read in the same batch as the page that failed) were kept from the first run.
    assert sorted(reader.pages_asked) == [5]


async def test_search_can_be_limited_to_some_documents(tmp_path: Path) -> None:
    store = VectorStore(LocalBlobStore(tmp_path), FakeEmbedderProvider(FakeEmbedder(32)), dimensions=32)
    await store.upsert_document("C/S", "acts", document_id="1", filename="a.pdf", chunks=CHUNKS[:5])
    await store.upsert_document("C/S", "acts", document_id="2", filename="a - Summary.txt", chunks=CHUNKS[5:])
    found = await store.search(
        "C/S", ["acts"], "alpha", top_k_per_category=3, top_k_overall=3, with_vectors=True, document_ids={"2"}
    )
    assert len(found.hits) == 3 and {hit.document_id for hit in found.hits} == {"2"}
    assert all(hit.vector is not None for hit in found.hits)
    assert [hit.score for hit in found.hits] == sorted((hit.score for hit in found.hits), reverse=True)
    none = await store.search("C/S", ["acts"], "alpha", top_k_per_category=3, top_k_overall=3, document_ids=set())
    assert none.hits == []
