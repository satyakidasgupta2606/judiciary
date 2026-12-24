"""Case -> New Writ Petition: drafted section by section from the input documents (scanned
first), saved as a PDF in the Writ Petition folder, searchable per case."""

from __future__ import annotations

from typing import Any

from httpx import AsyncClient

from tests.conftest import CASE_ID, wait_job
from tests.test_documents import upload

BASE_PATH = f"/api/v1/cases/{CASE_ID}"


async def test_default_prompts_are_the_nine_sections(client: AsyncClient) -> None:
    sections = (await client.get("/api/v1/writ-petition-prompts")).json()
    assert [section["title"] for section in sections][:3] == ["Cause Title", "Memo of Parties", "Synopsis"]
    assert len(sections) == 9
    assert sections[0]["role"] == "You are an expert Indian constitutional litigation drafter."
    assert "Zero Citation Hallucination Rule" in sections[5]["rules"]


async def test_create_petition_scans_inputs_drafts_each_section_saves_pdf_and_is_searchable(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await upload(
        client, "orders", "Impugned order.pdf", ["Order dated 4 March 2026 deleting 41,000 names."], should_embed=False
    )
    sections = (await client.get("/api/v1/writ-petition-prompts")).json()[:2]
    sections[1]["rules"] = "Number every party. My own changed rule."
    started = await client.post(
        f"{BASE_PATH}/writ-petitions",
        json={
            "model_id": "gpt-4.1",
            "inputs": [{"category": "orders", "filename": "Impugned order.pdf"}],
            "sections": sections,
        },
    )
    assert started.status_code == 202, started.text
    job = await wait_job(client, started.json()["id"])
    assert job["status"] == "done", job
    petition_id = job["result"]["writ_petition_id"]
    filename = job["result"]["filename"]

    # The input was scanned first (cleaning checked), as the scanner icon does.
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "orders"})).json()["items"]
    assert documents[0]["cleaning_status"] in ("cleaned", "not_required")

    petition = (await client.get(f"{BASE_PATH}/writ-petitions/{petition_id}")).json()
    assert [part["title"] for part in petition["sections"]] == ["Cause Title", "Memo of Parties"]
    assert petition["input_files"] == ["Impugned order.pdf"]

    # Saved in the Writ Petition folder as a PDF.
    folder = (await client.get(f"{BASE_PATH}/documents", params={"category": "writ-petition"})).json()["items"]
    assert [document["filename"] for document in folder] == [filename]
    pdf = await client.get(f"{BASE_PATH}/documents/writ-petition/{filename}")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")

    # Search: every word must appear (title, file names or text).
    assert [found["id"] for found in (await client.get(f"{BASE_PATH}/writ-petitions")).json()] == [petition_id]
    hit = (await client.get(f"{BASE_PATH}/writ-petitions", params={"q": "impugned"})).json()
    assert [found["id"] for found in hit] == [petition_id]
    assert (await client.get(f"{BASE_PATH}/writ-petitions", params={"q": "zebra"})).json() == []

    assert (await client.delete(f"{BASE_PATH}/writ-petitions/{petition_id}")).status_code == 204
    folder = (await client.get(f"{BASE_PATH}/documents", params={"category": "writ-petition"})).json()["items"]
    assert folder == []


async def test_create_petition_with_unknown_input_is_404(client: AsyncClient, case: dict[str, Any]) -> None:
    sections = (await client.get("/api/v1/writ-petition-prompts")).json()[:1]
    response = await client.post(
        f"{BASE_PATH}/writ-petitions",
        json={"model_id": "gpt-4.1", "inputs": [{"category": "orders", "filename": "nope.pdf"}], "sections": sections},
    )
    assert response.status_code == 404 and response.json()["code"] == "input_not_found"
