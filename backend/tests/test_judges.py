"""Master -> Judges."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from app import config

JUDGE = {
    "name": "Surya Kant",
    "court": "Supreme Court",
    "date_of_birth": "1962-02-10",
    "date_of_appointment": "2019-05-24",
    "date_of_retirement": "2027-02-09",
    "about": "Chief Justice of India from 24 November 2025.",
    "is_chief_justice": True,
}


async def test_add_list_and_edit_a_judge(client: AsyncClient) -> None:
    created = await client.post("/api/v1/judges", json=JUDGE)
    assert created.status_code == 201, created.text
    judge = created.json()
    assert {key: judge[key] for key in JUDGE} == JUDGE
    assert judge["id"] == "surya-kant-supreme-court"

    edited = await client.put(f"/api/v1/judges/{judge['id']}", json={**JUDGE, "about": "", "is_chief_justice": False})
    assert edited.status_code == 200, edited.text
    assert edited.json()["is_chief_justice"] is False and edited.json()["updated_at"]
    [listed] = (await client.get("/api/v1/judges")).json()
    assert listed["date_of_birth"] == "1962-02-10" and listed["about"] == ""


async def test_only_name_and_court_are_required(client: AsyncClient) -> None:
    response = await client.post("/api/v1/judges", json={"name": "Joymalya Bagchi", "court": "Supreme Court"})
    assert response.status_code == 201
    assert response.json()["date_of_birth"] is None and response.json()["is_chief_justice"] is False
    assert (await client.post("/api/v1/judges", json={"name": "No Court"})).status_code == 422
    assert (await client.post("/api/v1/judges", json={"court": "High Court"})).status_code == 422


@pytest.mark.parametrize(
    "dates",
    [
        {"date_of_birth": "1990-01-01", "date_of_appointment": "1980-01-01"},  # appointed before birth
        {"date_of_birth": "1990-01-01", "date_of_retirement": "1990-01-01"},
        {"date_of_appointment": "2020-01-01", "date_of_retirement": "2019-12-31"},  # retired before appointed
        {"date_of_birth": "not-a-date"},
    ],
)
async def test_dates_must_run_in_order(client: AsyncClient, dates: dict[str, str]) -> None:
    response = await client.post("/api/v1/judges", json={"name": "X", "court": "High Court", **dates})
    assert response.status_code == 422


async def test_the_court_is_one_of_the_three(client: AsyncClient) -> None:
    assert (await client.post("/api/v1/judges", json={**JUDGE, "court": "Tribunal"})).status_code == 422
    assert set(config.COURT_OPTIONS) == {"Supreme Court", "High Court", "District Court"}


async def test_one_judge_per_name_per_court(client: AsyncClient) -> None:
    assert (await client.post("/api/v1/judges", json=JUDGE)).status_code == 201
    duplicate = await client.post("/api/v1/judges", json={**JUDGE, "name": "SURYA  KANT"})
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "judge_exists"
    # The same name in another court is another judge (e.g. before elevation).
    assert (
        await client.post("/api/v1/judges", json={**JUDGE, "court": "High Court", "is_chief_justice": False})
    ).status_code == 201
    clash = await client.put("/api/v1/judges/surya-kant-high-court", json=JUDGE)  # renamed into the existing one
    assert clash.status_code == 409


async def test_delete_and_admins_only(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    await client.post("/api/v1/judges", json=JUDGE)
    assert (await client.delete("/api/v1/judges/surya-kant-supreme-court")).status_code == 204
    assert (await client.get("/api/v1/judges")).json() == []
    assert (await client.delete("/api/v1/judges/surya-kant-supreme-court")).status_code == 404

    monkeypatch.setattr(config, "AUTH_ADMIN_EMAILS", ["chief@court.in"])
    assert (await client.post("/api/v1/judges", json=JUDGE)).status_code == 403
    assert (await client.put("/api/v1/judges/x", json=JUDGE)).status_code == 403
    assert (await client.get("/api/v1/judges")).status_code == 200


PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32


async def test_a_judges_photo_is_optional_and_can_be_set_changed_and_removed(client: AsyncClient) -> None:
    judge = (await client.post("/api/v1/judges", json=JUDGE)).json()
    assert judge["has_photo"] is False  # not required
    path = f"/api/v1/judges/{judge['id']}/photo"
    assert (await client.get(path)).status_code == 404

    wrong = await client.put(path, files={"photo": ("a.png", b"not an image", "image/png")})
    assert wrong.status_code == 415 and wrong.json()["code"] == "photo_type"
    too_big = b"\x89PNG\r\n\x1a\n" + b"\x00" * config.ADVOCATE_PHOTO_MAX_BYTES
    assert (await client.put(path, files={"photo": ("a.png", too_big, "image/png")})).status_code == 413

    saved = await client.put(path, files={"photo": ("a.png", PNG, "image/png")})
    assert saved.status_code == 200, saved.text
    assert saved.json()["has_photo"] is True
    shown = await client.get(path)
    assert shown.status_code == 200 and shown.content == PNG and shown.headers["content-type"] == "image/png"

    # Editing the judge's details keeps the photo; a new one replaces it.
    await client.put(f"/api/v1/judges/{judge['id']}", json={**JUDGE, "about": "Edited."})
    [listed] = (await client.get("/api/v1/judges")).json()
    assert listed["has_photo"] is True and "photo_path" not in listed
    jpeg = b"\xff\xd8\xff" + b"\x00" * 16
    await client.put(path, files={"photo": ("b.jpg", jpeg, "image/jpeg")})
    assert (await client.get(path)).content == jpeg

    removed = await client.delete(path)
    assert removed.status_code == 200 and removed.json()["has_photo"] is False
    assert (await client.get(path)).status_code == 404
