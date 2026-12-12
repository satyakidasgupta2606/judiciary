from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from tests.conftest import CASE, CASE_ID, make_pdf, wait_job
from tests.test_documents import PROCEEDING_LINES, clean_and_embed

BASE = f"/api/v1/cases/{CASE_ID}"
JUDGES = ("Surya Kant", "Joymalya Bagchi")


@pytest.fixture
async def people(client: AsyncClient, case: dict[str, Any]) -> None:
    for name in JUDGES:
        await client.post("/api/v1/judges", json={"name": name, "court": "Supreme Court"})
    # CASE has Mr. A for the petitioner and Mr. B for the respondent.
    assert CASE["petitioner_lawyers"][0]["name"] == "Mr. A"  # type: ignore[index]


async def _upload(client: AsyncClient, category: str, **fields: str) -> Any:
    return await client.post(
        f"{BASE}/documents",
        data={"category": category, **fields},
        files={"file": ("Day 1.pdf", make_pdf(PROCEEDING_LINES), "application/pdf")},
    )


async def test_upload_records_the_judges_and_each_sides_advocates(client: AsyncClient, people: None) -> None:
    response = await _upload(
        client,
        "court-proceedings",
        judges="Surya Kant\nJoymalya Bagchi",
        petitioner_advocates="Mr. A",
        respondent_advocates="Mr. B",
    )
    assert response.status_code == 201, response.text
    await clean_and_embed(client, "court-proceedings", "Day 1.pdf")
    item = (await client.get(f"{BASE}/documents", params={"category": "court-proceedings"})).json()["items"][0]
    assert item["judges"] == ["Surya Kant", "Joymalya Bagchi"]  # as chosen
    assert (item["petitioner_advocates"], item["respondent_advocates"]) == (["Mr. A"], ["Mr. B"])


async def test_judges_are_never_read_from_the_text(client: AsyncClient, people: None) -> None:
    await _upload(client, "court-proceedings")
    await clean_and_embed(client, "court-proceedings", "Day 1.pdf")
    item = (await client.get(f"{BASE}/documents", params={"category": "court-proceedings"})).json()["items"][0]
    assert item["judges"] == []  # PROCEEDING_LINES says "Judges: Surya Kant, ...": not used
    assert item["petitioner_advocates"] == [] and item["respondent_advocates"] == []


async def test_people_can_be_changed_later_without_re_embedding(client: AsyncClient, people: None) -> None:
    await _upload(client, "court-proceedings")
    await clean_and_embed(client, "court-proceedings", "Day 1.pdf")
    url = f"{BASE}/documents/court-proceedings/Day 1.pdf/people"
    changed = await client.put(url, json={"judges": ["Joymalya Bagchi"], "respondent_advocates": ["Mr. B"]})
    assert changed.status_code == 200, changed.text
    body = changed.json()
    assert (body["judges"], body["petitioner_advocates"], body["respondent_advocates"]) == (
        ["Joymalya Bagchi"],
        [],
        ["Mr. B"],
    )
    assert body["embedding_status"] == "embedded"

    # Re-embedding keeps the chosen judges (the text is never read for judges).
    again = await client.post(f"{BASE}/documents/court-proceedings/Day 1.pdf/embedding", json={})
    await wait_job(client, again.json()["id"])
    item = (await client.get(f"{BASE}/documents", params={"category": "court-proceedings"})).json()["items"][0]
    assert item["judges"] == ["Joymalya Bagchi"]


@pytest.mark.parametrize(
    ("fields", "code"),
    [
        ({"judges": ["Nobody J"]}, "unknown_judge"),
        ({"petitioner_advocates": ["Mr. B"]}, "unknown_advocate"),  # Mr. B is for the respondent
        ({"respondent_advocates": ["Mr. Z"]}, "unknown_advocate"),
    ],
)
async def test_people_must_come_from_the_lists(
    client: AsyncClient, people: None, fields: dict[str, list[str]], code: str
) -> None:
    await _upload(client, "court-proceedings")
    await clean_and_embed(client, "court-proceedings", "Day 1.pdf")
    refused = await client.put(f"{BASE}/documents/court-proceedings/Day 1.pdf/people", json=fields)
    assert refused.status_code == 422 and refused.json()["code"] == code


async def test_people_are_only_for_court_proceedings(client: AsyncClient, people: None) -> None:
    refused = await _upload(client, "orders", judges="Surya Kant")
    assert refused.status_code == 422 and refused.json()["code"] == "people_not_allowed"
    missing = await client.put(f"{BASE}/documents/court-proceedings/nope.pdf/people", json={})
    assert missing.status_code == 404


@pytest.mark.parametrize(
    ("text", "iso"),
    [
        ("22nd Jan 2026", "2026-01-22"),
        ("6 December 2026", "2026-12-06"),
        ("22/01/2026", "2026-01-22"),
        ("1st Sept 2025", "2025-09-01"),
        ("sometime in 2025", None),
        ("", None),
    ],
)
def test_parse_hearing_date(text: str, iso: str | None) -> None:
    from app.domain.hearing_dates import parse_hearing_date

    assert parse_hearing_date(text) == iso


async def test_hearing_date_chosen_on_upload_and_edited_later(client: AsyncClient, people: None) -> None:
    response = await _upload(client, "court-proceedings", hearing_date="2026-01-22")
    assert response.status_code == 201, response.text
    await clean_and_embed(client, "court-proceedings", "Day 1.pdf")
    item = (await client.get(f"{BASE}/documents", params={"category": "court-proceedings"})).json()["items"][0]
    assert (item["hearing_date"], item["hearing_date_iso"]) == ("22 January 2026", "2026-01-22")

    url = f"{BASE}/documents/court-proceedings/Day 1.pdf/people"
    changed = (await client.put(url, json={"hearing_date": "2026-02-05"})).json()
    assert (changed["hearing_date"], changed["hearing_date_iso"]) == ("5 February 2026", "2026-02-05")
    again = await client.post(f"{BASE}/documents/court-proceedings/Day 1.pdf/embedding", json={})
    await wait_job(client, again.json()["id"])
    item = (await client.get(f"{BASE}/documents", params={"category": "court-proceedings"})).json()["items"][0]
    assert item["hearing_date"] == "5 February 2026"  # chosen: kept over the text's on re-embedding

    refused = await _upload(client, "orders", hearing_date="2026-01-22")
    assert refused.status_code == 422 and refused.json()["code"] == "people_not_allowed"
    bad = await client.put(url, json={"hearing_date": "22/01/2026"})
    assert bad.status_code == 422  # the API takes YYYY-MM-DD
