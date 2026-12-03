from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from httpx import AsyncClient

from app import config
from app.schemas.charges import ChargeRateItem
from app.services import charges as charges_module

TODAY = date(2026, 11, 30)
DEFAULT_ROW = {
    "service_charge_percent": 10.0,
    "gst_percent": 18.0,
    "usd_to_inr_rate": 88.0,
    "effective_date": "2000-01-01",
}


@pytest.fixture(autouse=True)
def fixed_today(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(charges_module, "get_today", lambda: TODAY)


def test_compute_top_up_with_default_row_matches_invoice() -> None:
    example = charges_module.compute_top_up(Decimal("5.00"), ChargeRateItem(**DEFAULT_ROW))
    assert (example.service_charge_usd, example.gst_base_usd, example.gst_usd) == (0.5, 5.5, 0.99)
    assert (example.total_usd, example.total_inr) == (6.49, 571.12)


async def test_get_charges_when_unset_seeds_default_with_example(client: AsyncClient) -> None:
    body = (await client.get("/api/v1/charges")).json()
    assert body["today"] == "2026-11-30"
    assert body["rows"] == [{**DEFAULT_ROW, "is_locked": True, "is_in_effect": True}]
    assert body["in_effect_example"]["total_usd"] == 6.49 and body["in_effect_example"]["total_inr"] == 571.12
    assert body["updated_by"] is None


async def test_update_charges_with_future_row_saves_and_keeps_old_row_in_effect(client: AsyncClient) -> None:
    future = {
        "service_charge_percent": 12.0,
        "gst_percent": 18.0,
        "usd_to_inr_rate": 90.0,
        "effective_date": "2027-01-01",
    }
    response = await client.put("/api/v1/charges", json={"rows": [future, DEFAULT_ROW]})
    assert response.status_code == 200
    body = response.json()
    assert [row["effective_date"] for row in body["rows"]] == ["2000-01-01", "2027-01-01"]
    assert [row["is_locked"] for row in body["rows"]] == [True, False]
    assert [row["is_in_effect"] for row in body["rows"]] == [True, False]
    assert body["updated_by"] == "judge@court.in" and body["updated_at"]


async def test_update_charges_with_row_starting_today_puts_it_in_effect(client: AsyncClient) -> None:
    today_row = {**DEFAULT_ROW, "usd_to_inr_rate": 89.0, "effective_date": "2026-11-30"}
    body = (await client.put("/api/v1/charges", json={"rows": [DEFAULT_ROW, today_row]})).json()
    assert [row["is_in_effect"] for row in body["rows"]] == [False, True]
    assert body["in_effect_example"]["total_inr"] == 577.61


@pytest.mark.parametrize(
    ("rows", "code"),
    [
        ([{**DEFAULT_ROW, "gst_percent": 12.0}], "locked_row_changed"),
        ([{**DEFAULT_ROW, "effective_date": "2027-01-01"}], "locked_row_changed"),
        ([DEFAULT_ROW, {**DEFAULT_ROW, "effective_date": "2026-11-29"}], "effective_date_in_past"),
        (
            [DEFAULT_ROW, {**DEFAULT_ROW, "effective_date": "2000-01-01", "gst_percent": 5.0}],
            "duplicate_effective_date",
        ),
    ],
)
async def test_update_charges_with_bad_schedule_returns_422(
    client: AsyncClient, rows: list[dict[str, object]], code: str
) -> None:
    await client.get("/api/v1/charges")  # seed
    response = await client.put("/api/v1/charges", json={"rows": rows})
    assert response.status_code == 422 and response.json()["code"] == code


async def test_update_charges_with_negative_percent_returns_validation_error(client: AsyncClient) -> None:
    response = await client.put("/api/v1/charges", json={"rows": [{**DEFAULT_ROW, "gst_percent": -1}]})
    assert response.status_code == 422 and response.json()["code"] == "validation_error"


async def test_get_charges_when_not_admin_returns_403(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "AUTH_ADMIN_EMAILS", ["chief@court.in"])
    response = await client.get("/api/v1/charges")
    assert response.status_code == 403 and response.json()["code"] == "admin_required"
