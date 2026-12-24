"""Master -> Lawyers and the lawyer rows on a case (picked from that list; active or inactive)."""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.repositories.list_cache import drop_cached_docs
from app.services.cases import format_case_block
from tests.conftest import CASE, CASE_ID


async def _add(client: AsyncClient, *names: str) -> None:
    for name in names:
        response = await client.post("/api/v1/lawyers", json={"name": name})
        assert response.status_code == 201, response.text


async def test_master_lawyers_add_list_sorted_refuse_duplicates_and_delete(client: AsyncClient) -> None:
    await _add(client, "Prashant Bhushan", "Kapil Sibal")
    listed = (await client.get("/api/v1/lawyers")).json()
    assert [lawyer["name"] for lawyer in listed] == ["Kapil Sibal", "Prashant Bhushan"]
    assert listed[0]["id"] == "kapil-sibal"

    duplicate = await client.post("/api/v1/lawyers", json={"name": "kapil  SIBAL"})
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "lawyer_exists"
    assert (await client.post("/api/v1/lawyers", json={"name": "  "})).status_code == 422

    assert (await client.delete("/api/v1/lawyers/kapil-sibal")).status_code == 204
    assert [lawyer["name"] for lawyer in (await client.get("/api/v1/lawyers")).json()] == ["Prashant Bhushan"]
    assert (await client.delete("/api/v1/lawyers/kapil-sibal")).status_code == 404


async def test_only_admins_change_the_list_but_everyone_reads_it(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "AUTH_ADMIN_EMAILS", ["chief@court.in"])
    refused = await client.post("/api/v1/lawyers", json={"name": "Kapil Sibal"})
    assert refused.status_code == 403 and refused.json()["code"] == "admin_required"
    assert (await client.delete("/api/v1/lawyers/kapil-sibal")).status_code == 403
    assert (await client.get("/api/v1/lawyers")).status_code == 200


async def test_a_case_keeps_lawyer_rows_with_inactive_ones(client: AsyncClient) -> None:
    await _add(client, "Mr. A", "Mr. B", "Kapil Sibal", "Rakesh Dwivedi")
    body = {
        **CASE,
        "petitioner_lawyers": [{"name": "Mr. A"}, {"name": "Kapil Sibal", "is_active": False}],
        "respondent_lawyers": [{"name": "Rakesh Dwivedi"}],
    }
    created = await client.post("/api/v1/cases", json=body)
    assert created.status_code == 201, created.text
    assert created.json()["petitioner_lawyers"] == [
        {"name": "Mr. A", "is_active": True},
        {"name": "Kapil Sibal", "is_active": False},
    ]
    found = (await client.get("/api/v1/cases", params={"query": "dwivedi"})).json()["items"]
    assert [item["id"] for item in found] == [CASE_ID]  # search finds lawyer names


async def test_lawyers_must_be_in_the_list_and_not_twice_on_a_side(client: AsyncClient) -> None:
    await _add(client, "Mr. A", "Mr. B")
    unknown = await client.post("/api/v1/cases", json={**CASE, "respondent_lawyers": [{"name": "Somebody New"}]})
    assert unknown.status_code == 422 and unknown.json()["code"] == "lawyer_not_listed"
    twice = await client.post(
        "/api/v1/cases", json={**CASE, "petitioner_lawyers": [{"name": "Mr. A"}, {"name": "mr. a"}]}
    )
    assert twice.status_code == 422


async def test_lawyers_already_on_a_case_stay_allowed_when_it_is_edited(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    # A case saved before lawyer rows: one text per side, names never added to Master -> Lawyers.
    await (
        services.db.collection("cases")
        .document(CASE_ID)
        .set({"petitioner_lawyers": "Gopal Sankaranarayanan; Vrinda Grover", "respondent_lawyers": "Mr. B"}, merge=True)
    )
    drop_cached_docs(services.db, "cases")  # written straight to the database, as by an old version
    shown = (await client.get(f"/api/v1/cases/{CASE_ID}")).json()
    assert shown["petitioner_lawyers"] == [
        {"name": "Gopal Sankaranarayanan", "is_active": True},
        {"name": "Vrinda Grover", "is_active": True},
    ]
    update = {key: value for key, value in shown.items() if key in CASE and key != "case_number"}
    update["petitioner_lawyers"] = [{"name": "Gopal Sankaranarayanan"}, {"name": "Vrinda Grover", "is_active": False}]
    response = await client.put(f"/api/v1/cases/{CASE_ID}", json=update)
    assert response.status_code == 200, response.text
    assert response.json()["petitioner_lawyers"][1] == {"name": "Vrinda Grover", "is_active": False}


def test_the_assistant_gets_active_lawyers_and_a_note_of_inactive_ones() -> None:
    block = format_case_block(
        {
            "case_number": "WP(C) 640/2025",
            "petitioner_lawyers": [{"name": "Kapil Sibal", "is_active": True}, {"name": "Mr. A", "is_active": False}],
            "respondent_lawyers": "Rakesh Dwivedi, Mr. B",  # an older case
        }
    )
    assert "Lawyers (Petitioners): Kapil Sibal (no longer appearing: Mr. A)" in block
    assert "Lawyers (Respondents): Rakesh Dwivedi; Mr. B" in block
    assert "Lawyers (Respondents): [not provided]" in format_case_block({"case_number": "x"}).replace(
        "Lawyers (Petitioners): [not provided]\n", ""
    )


ADVOCATE = {
    "name": "Prashant Bhushan",
    "aor_code": "1234",
    "mobile": "+91 9876543210",
    "email": "pb@example.in",
    "address": "B-16, Sector 14, Noida",
    "state": "Uttar Pradesh",
    "pin": "201301",
}


async def test_an_advocate_keeps_contact_details_and_can_be_edited(client: AsyncClient) -> None:
    created = await client.post("/api/v1/lawyers", json=ADVOCATE)
    assert created.status_code == 201, created.text
    assert {key: created.json()[key] for key in ADVOCATE} == ADVOCATE

    edited = await client.put(
        "/api/v1/lawyers/prashant-bhushan", json={**ADVOCATE, "mobile": "9123456780", "state": "Delhi", "pin": "110001"}
    )
    assert edited.status_code == 200, edited.text
    assert (edited.json()["mobile"], edited.json()["state"], edited.json()["pin"]) == ("9123456780", "Delhi", "110001")
    [listed] = (await client.get("/api/v1/lawyers")).json()
    assert listed["email"] == "pb@example.in" and listed["updated_at"]

    await _add(client, "Kapil Sibal")
    clash = await client.put("/api/v1/lawyers/prashant-bhushan", json={**ADVOCATE, "name": "kapil sibal"})
    assert clash.status_code == 409
    assert (await client.put("/api/v1/lawyers/nobody", json=ADVOCATE)).status_code == 404


@pytest.mark.parametrize(
    ("field", "value"),
    [("mobile", "12345"), ("mobile", "5876543210"), ("email", "not-an-email"), ("pin", "01234"), ("pin", "2013")],
)
async def test_contact_details_are_checked_when_filled_in(client: AsyncClient, field: str, value: str) -> None:
    response = await client.post("/api/v1/lawyers", json={**ADVOCATE, field: value})
    assert response.status_code == 422


async def test_only_the_name_is_required(client: AsyncClient) -> None:
    response = await client.post("/api/v1/lawyers", json={"name": "Vrinda Grover"})
    assert response.status_code == 201 and response.json()["state"] == ""


async def test_the_state_must_be_in_the_state_master(client: AsyncClient) -> None:
    response = await client.post("/api/v1/lawyers", json={**ADVOCATE, "state": "Atlantis"})
    assert response.status_code == 422 and response.json()["code"] == "state_not_listed"


async def test_state_master_starts_with_indias_states_and_admins_change_it(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    states = (await client.get("/api/v1/states")).json()
    names = [state["name"] for state in states]
    assert len(names) == 36 and names == sorted(names, key=str.lower)
    assert {"Uttar Pradesh", "Delhi", "Ladakh", "Tamil Nadu"} <= set(names)

    assert (await client.post("/api/v1/states", json={"name": "Overseas"})).status_code == 201
    assert (await client.post("/api/v1/states", json={"name": "delhi"})).status_code == 409
    assert (await client.delete("/api/v1/states/overseas")).status_code == 204
    assert len((await client.get("/api/v1/states")).json()) == 36

    monkeypatch.setattr(config, "AUTH_ADMIN_EMAILS", ["chief@court.in"])
    assert (await client.post("/api/v1/states", json={"name": "Overseas"})).status_code == 403
    assert (await client.delete("/api/v1/states/delhi")).status_code == 403
