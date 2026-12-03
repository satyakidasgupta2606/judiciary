from __future__ import annotations

from typing import Any

from httpx import AsyncClient

from tests.conftest import CASE, CASE_ID, LAWYERS

CASE_UPDATE = {key: value for key, value in CASE.items() if key != "case_number"}


async def test_create_case_with_valid_body_returns_case(client: AsyncClient, case: dict[str, Any]) -> None:
    assert case["id"] == CASE_ID  # slug of "WP(C) 123/2024": URL segment and Storage folder
    response = await client.get(f"/api/v1/cases/{CASE_ID}")
    assert response.status_code == 200 and response.json()["key_issues"] == ["Whether the revision is lawful"]


async def test_create_case_when_number_taken_returns_409(client: AsyncClient, case: dict[str, Any]) -> None:
    response = await client.post("/api/v1/cases", json=CASE)
    assert response.status_code == 409 and response.json()["code"] == "case_exists"
    # Differs only in punctuation and letter case: same id, so also a duplicate.
    response = await client.post("/api/v1/cases", json={**CASE, "case_number": "wp c 123-2024"})
    assert response.status_code == 409 and response.json()["code"] == "case_exists"
    # The same Court and Short Case Name are fine for another case: they no longer name a folder.
    response = await client.post("/api/v1/cases", json={**CASE, "case_number": "WP 9/2025"})
    assert response.status_code == 201 and response.json()["id"] == "wp-9-2025"


async def test_create_case_with_number_without_letters_or_digits_returns_422(client: AsyncClient) -> None:
    response = await client.post("/api/v1/cases", json={**CASE, "case_number": "//"})
    assert response.status_code == 422 and response.json()["code"] == "invalid_case_number"


async def test_update_case_with_new_name_saves_it(client: AsyncClient, case: dict[str, Any]) -> None:
    response = await client.put(f"/api/v1/cases/{CASE_ID}", json={**CASE_UPDATE, "case_name": "Renamed"})
    assert response.status_code == 200 and response.json()["case_name"] == "Renamed"
    assert response.json()["case_number"] == CASE["case_number"]


async def test_update_case_with_new_court_when_documents_exist_saves_it(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    services.db.docs["documents/x"] = {"case_id": CASE_ID, "category": "orders"}
    response = await client.put(
        f"/api/v1/cases/{CASE_ID}", json={**CASE_UPDATE, "court": "High Court", "short_case_name": "NEW"}
    )
    assert response.status_code == 200 and response.json()["court"] == "High Court"


async def test_list_cases_with_cursor_and_query_pages_and_filters(client: AsyncClient) -> None:
    for name in LAWYERS:
        await client.post("/api/v1/lawyers", json={"name": name})
    for number in range(5):
        response = await client.post(
            "/api/v1/cases",
            json={
                **CASE,
                "case_number": f"CA {number}/2025",
                "short_case_name": f"S{number}",
                "respondents": f"R{number}",
            },
        )
        assert response.status_code == 201
    first_page = (await client.get("/api/v1/cases", params={"limit": 2})).json()
    assert len(first_page["items"]) == 2 and first_page["next_cursor"]
    second_page = (await client.get("/api/v1/cases", params={"limit": 2, "cursor": first_page["next_cursor"]})).json()
    assert [item["case_number"] for item in second_page["items"]] == ["CA 2/2025", "CA 3/2025"]
    filtered = (await client.get("/api/v1/cases", params={"query": "r4"})).json()
    assert [item["case_number"] for item in filtered["items"]] == ["CA 4/2025"]


async def test_case_endpoint_with_unknown_case_returns_404(client: AsyncClient) -> None:
    response = await client.get("/api/v1/cases/missing/documents", params={"category": "orders"})
    assert response.status_code == 404 and response.json()["code"] == "case_not_found"
