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


async def upload_scanned(client: AsyncClient, filename: str = "Additional Affidavit.pdf") -> dict[str, Any]:
    response = await client.post(
        f"{BASE}",
        data={"category": "orders"},
        files={"file": (filename, make_scanned_pdf(AFFIDAVIT_LINES * 2, 3), "application/pdf")},
    )
    assert response.status_code == 202, response.text
    await wait_job(client, response.json()["job"]["id"])
    listed = (await client.get(BASE, params={"category": "orders"})).json()["items"]
    return dict(next(item for item in listed if item["filename"] == filename))


async def _read_calls(client: AsyncClient) -> int:
    calls = (await client.get("/api/v1/me/usage")).json()["recent_calls"]
    return sum(call["kind"] == "read_pages" for call in calls)


async def test_image_pages_are_read_once_and_become_the_documents_text(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await add_read_pages_model(client)
    services.model_factory.reply = READ_REPLY
    document = await upload_scanned(client)
    assert document["embedding_status"] == "embedded", document
    assert (document["page_count"], document["pages_read_count"], document["pages_unread_count"]) == (4, 3, 0)
    assert document["read_model_label"] == "Gemini 3.5 Flash Lite"
    assert await _read_calls(client) == 3  # one per image page, charged to the uploader

    # The summary (and Ask AI, through the embedded chunks) use the read text, page by page.
    summary = (
        await client.post(f"{BASE}/orders/Additional Affidavit.pdf/summary", json={"model_id": "gpt-4.1"})
    ).json()
    sent = summary["prompt"][0]["messages"][1]["content"]
    assert "[Page 1]\nADDITIONAL AFFIDAVIT" in sent and f"[Page 2]\n{READ_REPLY}" in sent
    assert "[Page 4]" in sent and "\n8\n" not in sent  # no bare stamped numbers

    # Embedding again reuses the read text: no page is read (or charged) twice.
    again = await client.post(f"{BASE}/orders/Additional Affidavit.pdf/embedding")
    await wait_job(client, again.json()["id"])
    assert await _read_calls(client) == 3

    # A new upload of the same name is read afresh; deleting it removes its read text.
    await upload_scanned(client)
    assert await _read_calls(client) == 6
    await client.delete(f"{BASE}/orders/Additional Affidavit.pdf")
    assert not [path for path in config.DOCUMENTS_ROOT.rglob("*.txt") if "document-text" in path.parts]


async def test_without_a_read_pages_model_the_pages_are_counted_as_unread(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    document = await upload_scanned(client)
    assert document["embedding_status"] == "embedded"
    assert (document["pages_read_count"], document["pages_unread_count"], document["read_model_label"]) == (0, 3, None)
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


async def test_a_page_read_as_nothing_keeps_its_own_text_and_is_retried_later(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: Any
) -> None:
    await add_read_pages_model(client)
    reader = PickyReader(empty_pages={3})
    monkeypatch.setattr(services, "model_factory", reader)
    document = await upload_scanned(client)
    # The document is embedded anyway; page 3 was asked twice, then kept with a note.
    assert document["embedding_status"] == "embedded", document["embedding_error"]
    assert (document["pages_read_count"], document["pages_failed"]) == (2, [3])
    assert document["pages_failed_reason"] == "RECITATION"
    assert sorted(reader.pages_asked) == [2, 3, 3, 4]
    stored = next(config.DOCUMENTS_ROOT.rglob("Additional Affidavit.pdf.txt")).read_text()
    assert "[Page 3]\n[Gemini 3.5 Flash Lite could not read this page's image (RECITATION)]" in stored
    assert "[Page 2]\nRead page 2." in stored

    # Embedding again asks only for page 3; pages 2 and 4 aren't read (or charged) again.
    reader.empty_pages = set()
    reader.pages_asked.clear()
    again = await client.post(f"{BASE}/orders/Additional Affidavit.pdf/embedding")
    await wait_job(client, again.json()["id"])
    assert reader.pages_asked == [3]
    listed = (await client.get(BASE, params={"category": "orders"})).json()["items"]
    document = next(item for item in listed if item["filename"] == "Additional Affidavit.pdf")
    assert (document["pages_read_count"], document["pages_failed"]) == (3, [])
