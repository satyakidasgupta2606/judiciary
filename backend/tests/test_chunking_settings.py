"""Chunking settings (Documents -> Chunking settings): chunk size and overlap per embedding."""

from __future__ import annotations

from typing import Any

from httpx import AsyncClient

from app.rag.text import split_text
from tests.conftest import CASE_ID, make_pdf, wait_job
from tests.test_documents import clean

BASE_PATH = f"/api/v1/cases/{CASE_ID}"
# About 1,800 characters of text over several lines.
ACT_LINES = [
    f"Section {number}. The electoral roll for every constituency shall be prepared and revised "
    "in the prescribed manner by the Electoral Registration Officer after due enquiry."
    for number in range(1, 13)
]


async def _upload(client: AsyncClient, name: str, **chunking: int) -> dict[str, Any]:
    """Upload, clean, then embed with these chunking settings: the Embed request's status and job."""
    uploaded = await client.post(
        f"{BASE_PATH}/documents",
        data={"category": "acts"},
        files={"file": (name, make_pdf(ACT_LINES), "application/pdf")},
    )
    assert uploaded.status_code == 201, uploaded.text
    await clean(client, "acts", name)
    response = await client.post(f"{BASE_PATH}/documents/acts/{name}/embedding", json=chunking)
    return {"status": response.status_code, "job": response.json(), "detail": response.text}


async def _record(services: Any, name: str) -> dict[str, Any]:
    snapshot = await services.db.collection("documents").document(f"{CASE_ID}__acts__{name}").get()
    return dict(snapshot.to_dict() or {})


async def test_upload_uses_the_chosen_chunk_size_and_overlap(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    small = await _upload(client, "Small chunks.pdf", chunk_size_chars=200, chunk_overlap_chars=33)
    large = await _upload(client, "Large chunks.pdf", chunk_size_chars=1000, chunk_overlap_chars=166)
    assert small["status"] == large["status"] == 202
    small_job = await wait_job(client, small["job"]["id"])
    large_job = await wait_job(client, large["job"]["id"])

    assert small_job["result"]["chunk_count"] > large_job["result"]["chunk_count"] >= 1
    record = await _record(services, "Small chunks.pdf")
    assert (record["chunk_size_chars"], record["chunk_overlap_chars"]) == (200, 33)
    listed = (await client.get(f"{BASE_PATH}/documents", params={"category": "acts"})).json()["items"]
    shown = {item["filename"]: (item["chunk_size_chars"], item["chunk_overlap_chars"]) for item in listed}
    assert shown == {"Small chunks.pdf": (200, 33), "Large chunks.pdf": (1000, 166)}  # shown on the chip
    index = await services.vector_store.load(f"supreme-court/{CASE_ID}", "acts")
    assert max(len(chunk.text) for chunk in index.chunks if chunk.filename == "Small chunks.pdf") <= 200


async def test_without_settings_the_defaults_are_used(client: AsyncClient, case: dict[str, Any], services: Any) -> None:
    accepted = await _upload(client, "Default.pdf")
    await wait_job(client, accepted["job"]["id"])
    record = await _record(services, "Default.pdf")
    assert (record["chunk_size_chars"], record["chunk_overlap_chars"]) == (300, 30)  # the test defaults


async def test_the_embed_button_and_embed_manage_use_the_settings_sent(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await wait_job(
        client, (await _upload(client, "Act.pdf", chunk_size_chars=1000, chunk_overlap_chars=0))["job"]["id"]
    )
    first = (await _record(services, "Act.pdf"))["chunk_count"]

    response = await client.post(
        f"{BASE_PATH}/documents/acts/Act.pdf/embedding", json={"chunk_size_chars": 150, "chunk_overlap_chars": 25}
    )
    assert response.status_code == 202, response.text
    await wait_job(client, response.json()["id"])
    record = await _record(services, "Act.pdf")
    assert record["chunk_size_chars"] == 150 and record["chunk_count"] > first

    response = await client.post(
        f"{BASE_PATH}/embedding-jobs",
        json={"mode": "all", "is_confirmed": True, "chunk_size_chars": 500, "chunk_overlap_chars": 80},
    )
    assert response.status_code == 202, response.text
    await wait_job(client, response.json()["id"])
    assert (await _record(services, "Act.pdf"))["chunk_size_chars"] == 500


async def test_overlap_must_be_less_than_the_size_and_within_range(client: AsyncClient, case: dict[str, Any]) -> None:
    refused = await _upload(client, "Bad.pdf", chunk_size_chars=100, chunk_overlap_chars=100)
    assert refused["status"] == 422 and "less than chunk_size_chars" in str(refused)
    assert (await _upload(client, "Bad.pdf", chunk_size_chars=20))["status"] == 422  # below 50
    assert (await _upload(client, "Bad.pdf", chunk_size_chars=6001))["status"] == 422  # above 6,000
    assert (await _upload(client, "Bad.pdf", chunk_size_chars=5000, chunk_overlap_chars=2001))["status"] == 422
    big = await _upload(client, "Big.pdf", chunk_size_chars=6000, chunk_overlap_chars=2000)
    assert big["status"] == 202  # the new largest settings are accepted

    response = await client.post(
        f"{BASE_PATH}/documents/acts/Any.pdf/embedding", json={"chunk_size_chars": 60, "chunk_overlap_chars": 60}
    )
    assert response.status_code == 422


async def test_meta_reports_the_limits_and_defaults(client: AsyncClient) -> None:
    meta = (await client.get("/api/v1/meta")).json()
    assert meta["chunk_size_chars"] == {"min": 50, "max": 6000, "default": 300}  # default: the test value
    assert meta["chunk_overlap_chars"] == {"min": 0, "max": 2000, "default": 30}


def test_split_text_keeps_chunks_within_the_size() -> None:
    text = " ".join(ACT_LINES)
    chunks = split_text(text, chunk_size_chars=120, chunk_overlap_chars=20)
    assert len(chunks) > 5 and all(len(chunk) <= 120 for chunk in chunks)
