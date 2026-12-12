from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app.domain.parties import split_party_names
from tests.conftest import CASE, CASE_ID, make_pdf
from tests.test_documents import clean_and_embed

BASE = f"/api/v1/cases/{CASE_ID}"


@pytest.mark.parametrize(
    ("text", "names"),
    [
        (
            "1. Association for Democratic Reforms\n2. Yogendra Yadav",
            ["Association for Democratic Reforms", "Yogendra Yadav"],
        ),
        ("Election Commission of India; Union of India", ["Election Commission of India", "Union of India"]),
        ("1. ADR 2. PUCL 3. Yogendra Yadav", ["ADR", "PUCL", "Yogendra Yadav"]),
        ("ADR\nadr\n", ["ADR"]),
        ("", []),
    ],
)
def test_split_party_names(text: str, names: list[str]) -> None:
    assert split_party_names(text) == names


async def _parties(client: AsyncClient, parties: dict[str, str]) -> None:
    updated = {key: value for key, value in CASE.items() if key != "case_number"}
    response = await client.put(BASE, json={**updated, **parties})
    assert response.status_code == 200, response.text


async def _upload(client: AsyncClient, category: str, **fields: str) -> Any:
    return await client.post(
        f"{BASE}/documents",
        data={"category": category, **fields},
        files={"file": ("Petition.pdf", make_pdf(["Grounds of the petition."]), "application/pdf")},
    )


async def test_the_case_lists_each_partys_names(client: AsyncClient, case: dict[str, Any]) -> None:
    await _parties(client, {"petitioners": "1. ADR\n2. PUCL", "respondents": "ECI; Union of India"})
    read = (await client.get(BASE)).json()
    assert read["petitioner_names"] == ["ADR", "PUCL"] and read["respondent_names"] == ["ECI", "Union of India"]


async def test_upload_records_who_filed_it(client: AsyncClient, case: dict[str, Any]) -> None:
    await _parties(client, {"petitioners": "1. ADR\n2. PUCL", "respondents": "ECI; Union of India"})
    response = await _upload(client, "writ-petition", filed_by_side="petitioner", filed_by="ADR\nPUCL")
    assert response.status_code == 201, response.text
    await clean_and_embed(client, "writ-petition", "Petition.pdf")
    listed = (await client.get(f"{BASE}/documents", params={"category": "writ-petition"})).json()["items"][0]
    assert (listed["filed_by_side"], listed["filed_by"]) == ("petitioner", ["ADR", "PUCL"])

    affidavit = await _upload(client, "affidavit", filed_by_side="respondent", filed_by="ECI")
    assert affidavit.status_code == 201 and affidavit.json()["document"]["filed_by"] == ["ECI"]
    plain = await _upload(client, "writ-petition")  # optional
    assert plain.status_code == 201 and plain.json()["document"]["filed_by"] == []


@pytest.mark.parametrize(
    ("category", "fields", "code"),
    [
        ("writ-petition", {"filed_by_side": "respondent", "filed_by": "ADR"}, "filed_by_unknown"),  # a petitioner
        ("writ-petition", {"filed_by_side": "both", "filed_by": "ADR"}, "filed_by_side"),
        ("writ-petition", {"filed_by": "ADR"}, "filed_by_side"),
        ("writ-petition", {"filed_by_side": "petitioner"}, "filed_by_empty"),
        ("orders", {"filed_by_side": "petitioner", "filed_by": "ADR"}, "filed_by_not_allowed"),
    ],
)
async def test_upload_refuses_both_sides_or_unknown_names(
    client: AsyncClient, case: dict[str, Any], category: str, fields: dict[str, str], code: str
) -> None:
    await _parties(client, {"petitioners": "ADR", "respondents": "ECI"})
    response = await _upload(client, category, **fields)
    assert response.status_code == 422 and response.json()["code"] == code


async def test_who_filed_it_can_be_changed_later(client: AsyncClient, case: dict[str, Any]) -> None:
    await _parties(client, {"petitioners": "1. ADR\n2. PUCL", "respondents": "ECI; Union of India"})
    await _upload(client, "affidavit")
    await clean_and_embed(client, "affidavit", "Petition.pdf")
    url = f"{BASE}/documents/affidavit/Petition.pdf/filed-by"

    changed = await client.put(url, json={"filed_by_side": "respondent", "filed_by": ["ECI", "Union of India"]})
    assert changed.status_code == 200, changed.text
    assert (changed.json()["filed_by_side"], changed.json()["filed_by"]) == ("respondent", ["ECI", "Union of India"])
    switched = await client.put(url, json={"filed_by_side": "petitioner", "filed_by": ["PUCL"]})
    assert switched.json()["filed_by"] == ["PUCL"]  # the other side replaces it: never both
    listed = (await client.get(f"{BASE}/documents", params={"category": "affidavit"})).json()["items"][0]
    assert (listed["filed_by_side"], listed["filed_by"], listed["embedding_status"]) == (
        "petitioner",
        ["PUCL"],
        "embedded",  # only the record changed
    )
    cleared = await client.put(url, json={})
    assert cleared.json()["filed_by"] == [] and cleared.json()["filed_by_side"] is None

    bad = await client.put(url, json={"filed_by_side": "petitioner", "filed_by": ["ECI"]})
    assert bad.status_code == 422 and bad.json()["code"] == "filed_by_unknown"
    missing = await client.put(f"{BASE}/documents/affidavit/nope.pdf/filed-by", json={})
    assert missing.status_code == 404
    other = await client.put(f"{BASE}/documents/orders/Petition.pdf/filed-by", json={})
    assert other.status_code == 422 and other.json()["code"] == "filed_by_not_allowed"
