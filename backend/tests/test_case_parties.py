"""New Writ Petition: each party's details are kept on the case and given to the AI."""

from __future__ import annotations

from httpx import AsyncClient

from app.services.cases import format_case_block


async def test_party_details_are_saved_with_age_from_birth_and_reach_the_case_block(client: AsyncClient) -> None:
    created = await client.post(
        "/api/v1/cases",
        json={
            "case_number": "Draft W.P. 20261223-220000",
            "court": "Supreme Court",
            "short_case_name": "Draft W.P.",
            "petitioners": "Ramesh Kumar",
            "petitioner_details": [
                {
                    "name": "Ramesh Kumar",
                    "date_of_birth": "1970-01-15",
                    "parentage": "S/o Late Shyam Kumar",
                    "address": "House 22, Ward 12",
                    "police_station": "Shakarpur",
                    "district": "East Delhi",
                    "state": "Delhi",
                    "pin": "110092",
                    "email": "ramesh@example.com",
                }
            ],
            "respondent_details": [{"name": "State Election Commission", "parentage": "Through its Secretary"}],
        },
    )
    assert created.status_code == 201, created.text
    case = created.json()
    assert case["petitioner_details"][0]["age"] >= 56
    block = format_case_block(case)
    assert "Petitioner No. 1: Ramesh Kumar; Date of Birth: 1970-01-15" in block
    assert "Police Station: Shakarpur" in block
    assert "Respondent No. 1: State Election Commission" in block and "PIN Code: [not given]" in block


async def test_party_details_are_checked(client: AsyncClient) -> None:
    response = await client.post(
        "/api/v1/cases",
        json={
            "case_number": "Draft W.P. 1",
            "court": "Supreme Court",
            "short_case_name": "Draft W.P.",
            "petitioner_details": [{"name": "A", "pin": "012345", "email": "not-an-email"}],
        },
    )
    assert response.status_code == 422
