"""Cleaning (the scanner icon): nothing runs on upload; cleaning checks a PDF's pages and either
makes a copy with only the pages that needed it replaced ("cleaned") or none ("not required");
only a cleaned or not-required PDF is embedded."""

from __future__ import annotations

import io
from typing import Any

import pytest
from httpx import AsyncClient
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DictionaryObject, FloatObject, NameObject

from app.rag.cleaned_pdf import describe_numbers, drop_markdown
from app.rag.pages import find_pages_to_read
from tests.conftest import CASE_ID, make_pdf, wait_job
from tests.test_documents import clean
from tests.test_read_pages import AFFIDAVIT_LINES, READ_REPLY, add_read_pages_model, listed, make_scanned_pdf

BASE = f"/api/v1/cases/{CASE_ID}/documents"
FILE = "Additional Affidavit.pdf"


def add_ink_note(data: bytes, page_index: int) -> bytes:
    """The PDF with a pen stroke (an Ink annotation) on one page, like a judge's remark."""
    writer = PdfWriter(clone_from=PdfReader(io.BytesIO(data)))
    stroke = ArrayObject([FloatObject(value) for value in (100, 100, 150, 140, 200, 120)])
    writer.add_annotation(
        page_number=page_index,
        annotation=DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Annot"),
                NameObject("/Subtype"): NameObject("/Ink"),
                NameObject("/Rect"): ArrayObject([FloatObject(value) for value in (90, 90, 210, 150)]),
                NameObject("/InkList"): ArrayObject([stroke]),
            }
        ),
    )
    buffer = io.BytesIO()
    writer.write(buffer)
    return buffer.getvalue()


async def _upload(client: AsyncClient, pdf: bytes, filename: str = FILE) -> dict[str, Any]:
    response = await client.post(BASE, data={"category": "orders"}, files={"file": (filename, pdf, "application/pdf")})
    assert response.status_code == 201, response.text
    return dict(response.json())


async def _add_second_model(client: AsyncClient) -> str:
    body = {
        "model_type": "read_pages",
        "is_reasoning_model": False,
        "provider_model_id": "openai:gpt-4.1",
        "label": "GPT-4.1 Read",
        "pricing": [
            {
                "input_usd_per_million_tokens": 2,
                "input_token_limit": 1_000_000,
                "output_usd_per_million_tokens": 8,
                "output_token_limit": 32_768,
                "effective_date": "2026-07-21",
            }
        ],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


def test_which_pages_need_cleaning() -> None:
    plain = make_scanned_pdf(AFFIDAVIT_LINES * 2, 0)
    assert find_pages_to_read(plain)[1] == [False]
    assert find_pages_to_read(add_ink_note(plain, 0))[1] == [True]  # typed, but with a pen note on it
    assert find_pages_to_read(make_pdf(["Sd/-"]))[1] == [False]  # almost no text and nothing drawn: blank


def test_helpers() -> None:
    assert describe_numbers([9, 3, 4, 5]) == "3-5, 9"
    assert drop_markdown("## ORDER\n1. **Facts.** The __petitioners__ - 8 - 2*3") == (
        "ORDER\n1. Facts. The petitioners - 8 - 2*3"
    )


async def test_upload_does_nothing_and_several_can_be_uploaded(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    for name in ("One.pdf", "Two.pdf", "Three.pdf"):
        uploaded = await _upload(client, make_pdf(AFFIDAVIT_LINES), name)
        assert uploaded["job"] is None
        assert (uploaded["document"]["cleaning_status"], uploaded["document"]["embedding_status"]) == (
            "not_done",
            "pending",
        )
    assert (await client.get(f"{BASE[: -len('/documents')]}/jobs")).json() == []  # nothing ran
    assert services.embedders.embedder.document_calls == 0


async def test_a_pdf_that_needs_no_cleaning_gets_no_copy_and_the_original_is_embedded(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    await _upload(client, make_pdf(AFFIDAVIT_LINES * 3))
    job = await clean(client, "orders", FILE)
    assert job["result"] == {"cleaning_status": "not_required", "pages_to_clean": 0}
    document = await listed(client)
    assert (document["cleaning_status"], document["cleaned_pages"], document["page_count"]) == ("not_required", [], 1)
    missing = await client.get(f"{BASE}/orders/{FILE}/cleaned")
    assert missing.status_code == 404 and missing.json()["code"] == "not_cleaned"
    embedded = await client.post(f"{BASE}/orders/{FILE}/embedding", json={})
    assert (await wait_job(client, embedded.json()["id"]))["status"] == "done"
    assert (await listed(client))["embedding_status"] == "embedded"


async def test_the_cleaned_copy_replaces_only_the_pages_that_needed_it(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await add_read_pages_model(client)
    gpt = await _add_second_model(client)  # several Read Pages models: the one chosen reads
    services.model_factory.reply = READ_REPLY
    original = add_ink_note(make_scanned_pdf(AFFIDAVIT_LINES * 2, 3), 0)
    await _upload(client, original)
    await clean(client, "orders", FILE, read_model_id=gpt)
    document = await listed(client)
    assert (document["cleaning_status"], document["cleaned_pages"]) == ("cleaned", [1, 2, 3, 4])
    assert document["read_model_label"] == "GPT-4.1 Read"
    assert {call[0] for call in services.model_factory.calls} == {gpt}

    response = await client.get(f"{BASE}/orders/{FILE}/cleaned")
    assert response.status_code == 200 and response.headers["content-type"] == "application/pdf"
    assert "Additional%20Affidavit%20-%20cleaned.pdf" in response.headers["content-disposition"]
    cleaned = PdfReader(io.BytesIO(response.content))
    assert len(cleaned.pages) == 4  # page for page
    second = " ".join(cleaned.pages[1].extract_text().split())
    assert "Page 2: written out from the page's image by GPT-4.1 Read" in second
    assert "Total electors: 1002" in second
    # The original is still there, unchanged.
    assert (await client.get(f"{BASE}/orders/{FILE}")).content == original
    embedded = await client.post(f"{BASE}/orders/{FILE}/embedding", json={})
    assert (await wait_job(client, embedded.json()["id"]))["status"] == "done"


async def test_a_page_that_needs_no_cleaning_is_copied_as_it_is(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await add_read_pages_model(client)
    services.model_factory.reply = READ_REPLY
    original = make_scanned_pdf(AFFIDAVIT_LINES * 2, 2)
    await _upload(client, original)
    await clean(client, "orders", FILE)
    cleaned = PdfReader(io.BytesIO((await client.get(f"{BASE}/orders/{FILE}/cleaned")).content))
    first = PdfReader(io.BytesIO(original)).pages[0]
    assert cleaned.pages[0].extract_text() == first.extract_text()  # page 1: the original page
    assert "Page 3: written out" in cleaned.pages[2].extract_text()


async def test_cleaning_refuses_what_it_cant_do(
    client: AsyncClient, case: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    await _upload(client, make_pdf(AFFIDAVIT_LINES))
    for bad in ("gpt-4.1", "nope"):  # a chat model, an unknown one
        response = await client.post(f"{BASE}/orders/{FILE}/cleaning", json={"read_model_id": bad})
        assert response.status_code == 422, response.text
    transcript = await client.post(f"{BASE}/orders/Day.txt/cleaning", json={})
    assert transcript.status_code == 404

    import importlib.util

    real = importlib.util.find_spec
    monkeypatch.setattr(importlib.util, "find_spec", lambda name, *rest: None if name == "fpdf" else real(name, *rest))
    response = await client.post(f"{BASE}/orders/{FILE}/cleaning", json={})
    assert response.status_code == 503 and response.json()["code"] == "cleaned_pdf_unavailable"
    assert "fpdf2" in response.json()["message"] and "pip install -r requirements.txt" in response.json()["message"]
