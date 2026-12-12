"""Read Pages: PDF pages that are images (scans, photos, handwriting) or whose text is garbled are
read by the enabled Read Pages model; the result is the document's text for everything."""

from __future__ import annotations

import io
from typing import Any

from httpx import AsyncClient
from PIL import Image, ImageDraw
from reportlab.lib.pagesizes import letter
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

from app import config
from app.rag.pages import find_pages_to_read, needs_reading
from tests.conftest import CASE_ID, wait_job

BASE = f"/api/v1/cases/{CASE_ID}/documents"
AFFIDAVIT_LINES = [
    "ADDITIONAL AFFIDAVIT ON BEHALF OF THE RESPONDENT ELECTION COMMISSION OF INDIA",
    "That the first stage of the Special Intensive Revision in the State of Bihar has been completed,",
    "and the Draft Electoral Roll has been duly published on 1st August 2025 after house-to-house visits.",
    "That the Commission shared the list of electors whose enumeration forms were not received.",
]
READ_REPLY = "प्रस्ताव संख्या - 01 [English: Resolution No. 01] Total electors: 1002"


def make_scanned_pdf(text_lines: list[str], image_pages: int) -> bytes:
    """A text page, then pages that are only pictures (like scanned annexures), each with a
    stamped page number in the text layer."""
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    for number, line in enumerate(text_lines, 1):
        pdf.drawString(50, 760 - 16 * number, line)
    pdf.showPage()
    for number in range(image_pages):
        picture = Image.new("RGB", (850, 1100), "white")
        ImageDraw.Draw(picture).text((80, 120), f"handwritten minutes {number}", fill="black")
        image_buffer = io.BytesIO()
        picture.save(image_buffer, format="PNG")
        image_buffer.seek(0)
        pdf.drawImage(ImageReader(image_buffer), 0, 0, width=letter[0], height=letter[1])
        pdf.drawString(300, 770, str(number + 8))  # the stamped page number: the only text
        pdf.showPage()
    pdf.save()
    return buffer.getvalue()


def test_which_pages_need_reading() -> None:
    assert needs_reading("8") and needs_reading("  \n 8-83 \n")  # only a stamped page number
    assert needs_reading("Wlth,~ -:-= • · d /y\" . . r; { , f.liiJi . . +>P'{ \\ I ( '·\\f(:C) " * 6)  # symbols
    kruti_dev = "dk;Zokgh ds fy, vkosnu i= izLrqr fd;k x;k Fkk rFkk mlds lkFk lHkh nLrkost layXu Fks " * 4
    assert needs_reading(kruti_dev)  # Hindi typed in an old non-Unicode font
    ordinary = " ".join(AFFIDAVIT_LINES) * 2
    assert not needs_reading(ordinary) and not needs_reading("मतदाता सूची विशेष गहन पुनरीक्षण " * 10)
    assert needs_reading(ordinary, image_coverage=1.0)  # a scan, even with the scanner's text on it

    pages, flags = find_pages_to_read(make_scanned_pdf(AFFIDAVIT_LINES * 2, 2))
    assert len(pages) == 3 and flags == [False, True, True]
    assert pages[1].strip() == "8"


async def add_read_pages_model(client: AsyncClient) -> None:
    body = {
        "model_type": "read_pages",
        "is_reasoning_model": False,
        "provider_model_id": "google_genai:gemini-3.5-flash-lite",
        "label": "Gemini 3.5 Flash Lite",
        "pricing": [
            {
                "input_usd_per_million_tokens": 0.3,
                "input_token_limit": 1_000_000,
                "output_usd_per_million_tokens": 2.5,
                "output_token_limit": 65_536,
                "effective_date": "2026-07-21",
            }
        ],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 201, response.text


async def upload_scanned(
    client: AsyncClient, filename: str = "Additional Affidavit.pdf", *, should_embed: bool = True
) -> dict[str, Any]:
    """Upload a PDF with 3 scanned pages, click the scanner icon (clean), then Embed if it cleaned."""
    response = await client.post(
        f"{BASE}",
        data={"category": "orders"},
        files={"file": (filename, make_scanned_pdf(AFFIDAVIT_LINES * 2, 3), "application/pdf")},
    )
    assert response.status_code == 201, response.text
    cleaning = await client.post(f"{BASE}/orders/{filename}/cleaning", json={})
    assert cleaning.status_code == 202, cleaning.text
    await wait_job(client, cleaning.json()["id"])
    if should_embed:
        embedding = await client.post(f"{BASE}/orders/{filename}/embedding", json={})
        assert embedding.status_code == 202, embedding.text
        await wait_job(client, embedding.json()["id"])
    return await listed(client, filename)


async def listed(client: AsyncClient, filename: str = "Additional Affidavit.pdf") -> dict[str, Any]:
    items = (await client.get(BASE, params={"category": "orders"})).json()["items"]
    return dict(next(item for item in items if item["filename"] == filename))


async def _read_calls(client: AsyncClient) -> int:
    calls = (await client.get("/api/v1/me/usage")).json()["recent_calls"]
    return sum(call["kind"] == "read_pages" for call in calls)


async def test_cleaning_reads_the_image_pages_once_and_the_cleaned_text_is_embedded(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await add_read_pages_model(client)
    services.model_factory.reply = READ_REPLY
    document = await upload_scanned(client)
    assert (document["cleaning_status"], document["embedding_status"]) == ("cleaned", "embedded"), document
    assert (document["page_count"], document["pages_read_count"], document["cleaned_pages"]) == (4, 3, [2, 3, 4])
    assert document["read_model_label"] == "Gemini 3.5 Flash Lite"
    assert await _read_calls(client) == 3  # one per page that needed cleaning, charged to the user

    # The summary (and Ask AI, through the embedded chunks) use the cleaned text, page by page.
    summary = (
        await client.post(f"{BASE}/orders/Additional Affidavit.pdf/summary", json={"model_id": "gpt-4.1"})
    ).json()
    sent = summary["prompt"][0]["messages"][1]["content"]
    assert "[Page 1]\nADDITIONAL AFFIDAVIT" in sent and f"[Page 2]\n{READ_REPLY}" in sent
    assert "[Page 4]" in sent and "\n8\n" not in sent  # no bare stamped numbers

    # Cleaning again reads nothing twice, and the text is unchanged: still embedded.
    again = await client.post(f"{BASE}/orders/Additional Affidavit.pdf/cleaning", json={})
    await wait_job(client, again.json()["id"])
    assert await _read_calls(client) == 3
    assert (await listed(client))["embedding_status"] == "embedded"

    # A new upload of the same name starts over: not cleaned, not embedded.
    document = await upload_scanned(client, should_embed=False)
    assert await _read_calls(client) == 6 and document["cleaning_status"] == "cleaned"
    await client.delete(f"{BASE}/orders/Additional Affidavit.pdf")
    leftovers = [path for path in config.DOCUMENTS_ROOT.rglob("*") if "document-text" in path.parts and path.is_file()]
    assert leftovers == []


async def test_without_a_read_pages_model_a_pdf_that_needs_cleaning_stays_not_done(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    document = await upload_scanned(client, should_embed=False)
    assert document["cleaning_status"] == "not_done"
    assert "3 page(s) need cleaning, but no Read Pages model is enabled" in document["cleaning_error"]
    refused = await client.post(f"{BASE}/orders/Additional Affidavit.pdf/embedding", json={})
    assert refused.status_code == 409 and refused.json()["code"] == "not_cleaned"
    assert await _read_calls(client) == 0


async def test_read_pages_models_must_read_images(client: AsyncClient) -> None:
    body = {
        "model_type": "read_pages",
        "is_reasoning_model": False,
        "provider_model_id": "groq:llama-3.3-70b-versatile",
        "label": "Llama",
        "pricing": [
            {
                "input_usd_per_million_tokens": 1,
                "input_token_limit": 1000,
                "output_usd_per_million_tokens": 1,
                "output_token_limit": 1000,
                "effective_date": "2026-01-01",
            }
        ],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 422 and response.json()["code"] == "read_pages_provider_not_supported"


class PickyReader:
    """A Read Pages stand-in that returns nothing (finish reason RECITATION) for chosen pages."""

    def __init__(self, empty_pages: set[int]) -> None:
        self.empty_pages = empty_pages
        self.pages_asked: list[int] = []

    def __call__(self, spec: Any, **_: Any) -> Any:
        from langchain_core.messages import AIMessage
        from langchain_core.runnables import RunnableLambda

        def reply(messages: list[Any]) -> AIMessage:
            prompt = messages[-1].content[0]["text"]  # "Page 3 of 4 of …"
            page = int(prompt.split()[1])
            self.pages_asked.append(page)
            if page in self.empty_pages:
                return AIMessage(content="", response_metadata={"finish_reason": "RECITATION"})
            return AIMessage(content=f"Read page {page}.")

        return RunnableLambda(reply)


async def test_a_page_read_as_nothing_is_kept_as_it_is_and_retried_on_the_next_cleaning(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: Any
) -> None:
    await add_read_pages_model(client)
    reader = PickyReader(empty_pages={3})
    monkeypatch.setattr(services, "model_factory", reader)
    document = await upload_scanned(client)
    # Cleaned anyway; page 3 was asked twice, then kept as it is (its own text, with a note).
    assert (document["cleaning_status"], document["embedding_status"]) == ("cleaned", "embedded")
    assert (document["pages_read_count"], document["cleaned_pages"], document["pages_failed"]) == (2, [2, 4], [3])
    assert document["pages_failed_reason"] == "RECITATION"
    assert sorted(reader.pages_asked) == [2, 3, 3, 4]
    stored = next(config.DOCUMENTS_ROOT.rglob("Additional Affidavit.pdf.txt")).read_text()
    assert "[Page 3]\n[Gemini 3.5 Flash Lite could not read this page's image (RECITATION)]" in stored
    assert "[Page 2]\nRead page 2." in stored

    # Cleaning again asks only for page 3; the text changed, so it waits to be embedded again.
    reader.empty_pages = set()
    reader.pages_asked.clear()
    again = await client.post(f"{BASE}/orders/Additional Affidavit.pdf/cleaning", json={})
    await wait_job(client, again.json()["id"])
    assert reader.pages_asked == [3]
    document = await listed(client)
    assert (document["pages_read_count"], document["cleaned_pages"], document["pages_failed"]) == (3, [2, 3, 4], [])
    assert document["embedding_status"] == "pending"
