from __future__ import annotations

import datetime as dt
from typing import Any

from httpx import AsyncClient

from tests.conftest import CASE_ID

PATH = f"/api/v1/cases/{CASE_ID}/witnesses"


async def test_a_cases_witnesses_are_added_edited_and_removed(client: AsyncClient, case: dict[str, Any]) -> None:
    assert (await client.get(PATH)).json() == []
    born = dt.date.today().replace(year=dt.date.today().year - 40) - dt.timedelta(days=1)
    body = {
        "name": "Ramesh Kumar",
        "gender": "Male",
        "date_of_birth": born.isoformat(),
        "age": 3,  # worked out from the Date of Birth instead
        "address": "12, MG Road",
        "state": "Delhi",
        "pin": "110001",
        "hearings": [{"date": "2027-01-15", "time": "14:30"}, {"date": "2027-01-10", "time": "10:30"}],
    }
    added = await client.post(PATH, json=body)
    assert added.status_code == 201, added.text
    witness = added.json()
    assert witness["age"] == 40
    assert [hearing["date"] for hearing in witness["hearings"]] == ["2027-01-10", "2027-01-15"]  # by date
    assert (await client.get(PATH)).json()[0]["name"] == "Ramesh Kumar"

    # Only the name is required; age without a Date of Birth is kept as typed.
    minimal = await client.post(PATH, json={"name": "Sita Devi", "age": 62})
    assert minimal.status_code == 201 and minimal.json()["age"] == 62

    for wrong in (
        {"name": ""},
        {"name": "X", "gender": "Unknown"},
        {"name": "X", "pin": "012345"},
        {"name": "X", "age": 200},
        {"name": "X", "date_of_birth": "2999-01-01"},
        {"name": "X", "hearings": [{"date": "2027-01-10", "time": "25:00"}]},
    ):
        assert (await client.post(PATH, json=wrong)).status_code == 422, wrong
    assert (await client.post(PATH, json={"name": "X", "state": "Atlantis"})).json()["code"] == "state_not_listed"

    edited = await client.put(f"{PATH}/{witness['id']}", json={**body, "hearings": []})
    assert edited.status_code == 200 and edited.json()["hearings"] == []
    assert (await client.delete(f"{PATH}/{witness['id']}")).status_code == 204
    assert [item["name"] for item in (await client.get(PATH)).json()] == ["Sita Devi"]
    assert (await client.delete(f"{PATH}/{witness['id']}")).status_code == 404
    assert (await client.get("/api/v1/cases/no-such-case/witnesses")).json()["code"] == "case_not_found"
