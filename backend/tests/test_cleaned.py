"""Read pages with (Chunking settings): the Read Pages model is chosen per upload or Embed, or
none; notes written on a page are read too; the cleaned PDF shows the text that is embedded."""

from __future__ import annotations

import io
from typing import Any

from httpx import AsyncClient
from pypdf import PdfReader, PdfWriter
from pypdf.generic import ArrayObject, DictionaryObject, FloatObject, NameObject

from app import config
from app.rag.cleaned_pdf import describe_numbers, drop_markdown, split_pages
from app.rag.pages import find_pages_to_read
from tests.conftest import CASE_ID, wait_job
from tests.test_read_pages import AFFIDAVIT_LINES, READ_REPLY, add_read_pages_model, make_scanned_pdf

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


async def _add_second_model(client: AsyncClient) -> None:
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


async def _read_models(client: AsyncClient) -> dict[str, str]:
    meta = (await client.get("/api/v1/meta")).json()
    return {model["label"]: model["id"] for model in meta["read_pages_models"]}


async def _upload(client: AsyncClient, read_model_id: str | None, pdf: bytes | None = None) -> dict[str, Any]:
    data = {"category": "orders"} | ({"read_model_id": read_model_id} if read_model_id is not None else {})
    response = await client.post(
        BASE, data=data, files={"file": (FILE, pdf or make_scanned_pdf(AFFIDAVIT_LINES * 2, 3), "application/pdf")}
    )
    assert response.status_code == 202, response.text
    await wait_job(client, response.json()["job"]["id"])
    return await _listed(client)


async def _listed(client: AsyncClient) -> dict[str, Any]:
    items = (await client.get(BASE, params={"category": "orders"})).json()["items"]
    return dict(next(item for item in items if item["filename"] == FILE))


async def _embed(client: AsyncClient, read_model_id: str) -> dict[str, Any]:
    response = await client.post(f"{BASE}/orders/{FILE}/embedding", json={"read_model_id": read_model_id})
    assert response.status_code == 202, response.text
    await wait_job(client, response.json()["id"])
    return await _listed(client)


def test_a_page_with_handwritten_notes_is_read() -> None:
    plain = make_scanned_pdf(AFFIDAVIT_LINES * 2, 0)
    assert find_pages_to_read(plain)[1] == [False]
    assert find_pages_to_read(add_ink_note(plain, 0))[1] == [True]  # typed, but with a pen note on it


def test_helpers() -> None:
    assert describe_numbers([9, 3, 4, 5]) == "3-5, 9"
    assert split_pages("[Page 1]\nOne\n\n[Page 3]\nThree") == {1: "One", 3: "Three"}
    assert (
        drop_markdown("## ORDER\n1. **Facts.** The __petitioners__ - 8 - 2*3")
        == "ORDER\n1. Facts. The petitioners - 8 - 2*3"
    )


async def test_the_chosen_model_reads_the_pages_and_none_reads_none(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await add_read_pages_model(client)
    await _add_second_model(client)  # several Read Pages models may be enabled now
    models = await _read_models(client)
    assert set(models) == {"Gemini 3.5 Flash Lite", "GPT-4.1 Read"}
    services.model_factory.reply = READ_REPLY

    document = await _upload(client, models["GPT-4.1 Read"])
    assert (document["pages_read_count"], document["read_model_label"]) == (3, "GPT-4.1 Read")
    assert [call[0] for call in services.model_factory.calls] == [models["GPT-4.1 Read"]]

    # The same model again: nothing is read twice. Another model reads the pages afresh.
    await _embed(client, models["GPT-4.1 Read"])
    assert len(services.model_factory.calls) == 1
    document = await _embed(client, models["Gemini 3.5 Flash Lite"])
    assert document["read_model_label"] == "Gemini 3.5 Flash Lite"
    assert services.model_factory.calls[-1][0] == models["Gemini 3.5 Flash Lite"]

    # None: the text layer as it is, the image pages counted as unread; the summary uses it too.
    document = await _embed(client, config.READ_PAGES_NONE)
    assert (document["pages_read_count"], document["pages_unread_count"]) == (0, 3)
    summary = (await client.post(f"{BASE}/orders/{FILE}/summary", json={"model_id": "gpt-4.1"})).json()
    assert READ_REPLY not in summary["prompt"][0]["messages"][1]["content"]

    for bad in ("gpt-4.1", "nope"):  # a chat model, an unknown one
        response = await client.post(f"{BASE}/orders/{FILE}/embedding", json={"read_model_id": bad})
        assert response.status_code == 422, response.text
    refused = await client.post(
        BASE,
        data={"category": "orders", "read_model_id": "gpt-4.1"},
        files={"file": ("Other.pdf", make_scanned_pdf(AFFIDAVIT_LINES, 1), "application/pdf")},
    )
    assert refused.status_code == 422 and refused.json()["code"] == "not_a_read_pages_model"


async def test_the_cleaned_pdf_has_every_page_and_marks_those_read(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await add_read_pages_model(client)
    services.model_factory.reply = READ_REPLY
    await _upload(client, None)  # older clients send no model: the first enabled one reads

    response = await client.get(f"{BASE}/orders/{FILE}/cleaned")
    assert response.status_code == 200 and response.headers["content-type"] == "application/pdf"
    assert "Additional%20Affidavit%20-%20cleaned.pdf" in response.headers["content-disposition"]
    cleaned = PdfReader(io.BytesIO(response.content))
    assert len(cleaned.pages) == 4  # one per original page (this text fits a page each)
    first = cleaned.pages[0].extract_text()
    assert "3 of 4 pages written out from their images by Gemini 3.5 Flash Lite: 2-4" in " ".join(first.split())
    assert "ADDITIONAL AFFIDAVIT" in first
    second = " ".join(cleaned.pages[1].extract_text().split())
    assert "Page 2 - written out from the image by Gemini 3.5 Flash Lite" in second
    assert "Total electors: 1002" in second
    assert list(config.DOCUMENTS_ROOT.rglob("*.cleaned.pdf"))  # kept for the next download

    # The original is still there as uploaded; a re-read with no model drops the cached copy.
    original = await client.get(f"{BASE}/orders/{FILE}")
    assert original.content.startswith(b"%PDF-") and len(PdfReader(io.BytesIO(original.content)).pages) == 4
    await _embed(client, config.READ_PAGES_NONE)
    assert not list(config.DOCUMENTS_ROOT.rglob("*.cleaned.pdf"))
    plain = PdfReader(io.BytesIO((await client.get(f"{BASE}/orders/{FILE}/cleaned")).content))
    assert "3 of 4 pages look like images, handwriting or garbled text, but no Read Pages model" in " ".join(
        plain.pages[0].extract_text().split()
    )

    await client.delete(f"{BASE}/orders/{FILE}")
    assert not list(config.DOCUMENTS_ROOT.rglob("*.cleaned.pdf"))
    assert (await client.get(f"{BASE}/orders/{FILE}/cleaned")).status_code == 404
