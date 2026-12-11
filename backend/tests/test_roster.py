"""Roster: schedule, list by month or date, reschedule (keeping the earlier date), delete."""

from __future__ import annotations

import typing
from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.schemas.roster import CauselistType
from tests.conftest import CASE, CASE_ID

BENCH = [
    {"name": "Surya Kant", "court": "Supreme Court"},
    {"name": "Joymalya Bagchi", "court": "Supreme Court"},
]


@pytest.fixture
async def judge_ids(client: AsyncClient, case: dict[str, Any]) -> list[str]:
    return [(await client.post("/api/v1/judges", json=judge)).json()["id"] for judge in BENCH]


def hearing(judge_ids: list[str], **changes: Any) -> dict[str, Any]:
    return {
        "case_id": CASE_ID,
        "court_no": "1",
        "hearing_date": "2026-12-04",
        "start_time": "10:30",
        "duration_minutes": 45,
        "judge_ids": judge_ids,
        "causelist_type": "Regular",
        **changes,
    }


async def test_causelist_types_match_config() -> None:
    assert typing.get_args(CauselistType) == config.ROSTER_CAUSELIST_TYPES


async def test_schedule_and_list_by_month_and_date(client: AsyncClient, judge_ids: list[str]) -> None:
    created = await client.post("/api/v1/roster", json=hearing(judge_ids))
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["judges"] == [
        {"id": judge_ids[0], "name": "Surya Kant", "is_lead": False},
        {"id": judge_ids[1], "name": "Joymalya Bagchi", "is_lead": False},
    ]
    assert body["status"] == "scheduled" and body["start_time"] == "10:30" and body["causelist_type"] == "Regular"
    await client.post("/api/v1/roster", json=hearing(judge_ids, start_time="09:15", court_no="3"))
    await client.post("/api/v1/roster", json=hearing(judge_ids, hearing_date="2026-12-18"))
    await client.post("/api/v1/roster", json=hearing(judge_ids, hearing_date="2027-01-04"))

    month = (await client.get("/api/v1/roster", params={"month": "2026-12"})).json()
    assert [(h["hearing_date"], h["start_time"]) for h in month] == [
        ("2026-12-04", "09:15"),
        ("2026-12-04", "10:30"),
        ("2026-12-18", "10:30"),
    ]
    day = (await client.get("/api/v1/roster", params={"date": "2026-12-04"})).json()
    assert [h["court_no"] for h in day] == ["3", "1"]
    assert (await client.get("/api/v1/roster")).status_code == 422
    assert (await client.get("/api/v1/roster", params={"month": "2026-13"})).status_code == 422


@pytest.mark.parametrize(
    "changes",
    [
        {"case_id": "  "},
        {"court_no": ""},
        {"start_time": "25:00"},
        {"start_time": "10.30"},
        {"duration_minutes": 0},
        {"duration_minutes": config.ROSTER_DURATION_MINUTES_RANGE[1] + 1},
        {"judge_ids": []},
        {"causelist_type": "Urgent"},
        {"hearing_date": "2026-02-30"},
    ],
)
async def test_rejects_bad_fields(client: AsyncClient, judge_ids: list[str], changes: dict[str, Any]) -> None:
    assert (await client.post("/api/v1/roster", json={**hearing(judge_ids), **changes})).status_code == 422


async def test_judges_must_be_in_the_master(client: AsyncClient, judge_ids: list[str]) -> None:
    response = await client.post("/api/v1/roster", json=hearing([*judge_ids, "nobody-high-court"]))
    assert response.status_code == 422 and response.json()["code"] == "unknown_judge"


async def test_reschedule_keeps_the_earlier_hearing(client: AsyncClient, judge_ids: list[str]) -> None:
    first = (await client.post("/api/v1/roster", json=hearing(judge_ids))).json()
    moved = await client.post(
        f"/api/v1/roster/{first['id']}/reschedule",
        json={"hearing_date": "2027-01-11", "start_time": "11:00", "reason": "Bench not sitting"},
    )
    assert moved.status_code == 201, moved.text
    new = moved.json()
    assert new["id"] != first["id"] and new["status"] == "scheduled"
    assert (new["hearing_date"], new["start_time"], new["case_no"], new["court_no"]) == (
        "2027-01-11",
        "11:00",
        "WP(C) 123/2024",
        "1",
    )
    assert new["rescheduled_from_id"] == first["id"] and new["rescheduled_from_date"] == "2026-12-04"
    assert new["rescheduled_from_time"] == "10:30"
    assert new["reschedule_reason"] == "Bench not sitting" and new["judges"] == first["judges"]

    [earlier] = (await client.get("/api/v1/roster", params={"date": "2026-12-04"})).json()
    assert earlier["status"] == "rescheduled" and earlier["start_time"] == "10:30"
    assert (earlier["rescheduled_to_id"], earlier["rescheduled_to_date"], earlier["rescheduled_to_time"]) == (
        new["id"],
        "2027-01-11",
        "11:00",
    )
    again = await client.post(
        f"/api/v1/roster/{first['id']}/reschedule", json={"hearing_date": "2027-02-01", "start_time": "11:00"}
    )
    assert again.status_code == 409
    same = await client.post(
        f"/api/v1/roster/{new['id']}/reschedule", json={"hearing_date": "2027-01-11", "start_time": "11:00"}
    )
    assert same.status_code == 422
    missing = await client.post(
        "/api/v1/roster/nope/reschedule", json={"hearing_date": "2027-01-11", "start_time": "11:00"}
    )
    assert missing.status_code == 404


async def test_delete_clears_the_link_and_keeps_the_other(client: AsyncClient, judge_ids: list[str]) -> None:
    first = (await client.post("/api/v1/roster", json=hearing(judge_ids))).json()
    new = (
        await client.post(
            f"/api/v1/roster/{first['id']}/reschedule", json={"hearing_date": "2026-12-10", "start_time": "10:30"}
        )
    ).json()
    assert (await client.delete(f"/api/v1/roster/{new['id']}")).status_code == 204
    [earlier] = (await client.get("/api/v1/roster", params={"month": "2026-12"})).json()
    assert earlier["id"] == first["id"] and earlier["status"] == "rescheduled"
    assert earlier["rescheduled_to_id"] is None and earlier["rescheduled_to_date"] is None
    assert (await client.delete(f"/api/v1/roster/{new['id']}")).status_code == 404


async def test_judge_names_stay_after_the_judge_is_deleted(client: AsyncClient, judge_ids: list[str]) -> None:
    await client.post("/api/v1/roster", json=hearing(judge_ids))
    await client.delete(f"/api/v1/judges/{judge_ids[0]}")
    [kept] = (await client.get("/api/v1/roster", params={"date": "2026-12-04"})).json()
    assert kept["judges"][0]["name"] == "Surya Kant"


async def test_meta_has_causelist_types_and_durations(client: AsyncClient) -> None:
    meta = (await client.get("/api/v1/meta")).json()
    assert meta["causelist_types"] == list(config.ROSTER_CAUSELIST_TYPES)
    assert meta["hearing_duration_minutes"]["default"] == config.ROSTER_DURATION_MINUTES_DEFAULT


async def test_copies_the_case_number_court_and_active_advocates(client: AsyncClient, judge_ids: list[str]) -> None:
    await client.post("/api/v1/lawyers", json={"name": "Mr. C"})
    await client.put(
        f"/api/v1/cases/{CASE_ID}",
        json={
            "court": "Supreme Court",
            "petitioner_lawyers": [{"name": "Mr. A", "is_active": True}, {"name": "Mr. C", "is_active": False}],
            "respondent_lawyers": [{"name": "Mr. B", "is_active": True}],
        },
    )
    body = (await client.post("/api/v1/roster", json=hearing(judge_ids))).json()
    assert (body["case_id"], body["case_no"], body["court"]) == (CASE_ID, "WP(C) 123/2024", "Supreme Court")
    assert (body["petitioner_advocates"], body["respondent_advocates"]) == (["Mr. A"], ["Mr. B"])
    moved = await client.post(
        f"/api/v1/roster/{body['id']}/reschedule", json={"hearing_date": "2026-12-11", "start_time": "10:30"}
    )
    assert moved.json()["petitioner_advocates"] == ["Mr. A"] and moved.json()["court"] == "Supreme Court"


async def test_the_case_must_be_saved_and_the_judges_of_its_court(client: AsyncClient, judge_ids: list[str]) -> None:
    unknown = await client.post("/api/v1/roster", json=hearing(judge_ids, case_id="no-such-case"))
    assert unknown.status_code == 422 and unknown.json()["code"] == "unknown_case"
    high_court = (await client.post("/api/v1/judges", json={"name": "A. Rao", "court": "High Court"})).json()["id"]
    wrong_court = await client.post("/api/v1/roster", json=hearing([*judge_ids, high_court]))
    assert wrong_court.status_code == 422 and wrong_court.json()["code"] == "judge_not_in_court"


async def test_lists_every_hearing_of_a_case_by_date(client: AsyncClient, judge_ids: list[str], services: Any) -> None:
    first = (await client.post("/api/v1/roster", json=hearing(judge_ids, hearing_date="2026-12-18"))).json()
    await client.post("/api/v1/roster", json=hearing(judge_ids, hearing_date="2026-12-04"))
    await client.post(
        f"/api/v1/roster/{first['id']}/reschedule", json={"hearing_date": "2027-01-11", "start_time": "11:00"}
    )
    # One typed in before cases were picked: found by its case number.
    await (
        services.db.collection(config.COLLECTION_ROSTER)
        .document("legacy")
        .set({**hearing([], hearing_date="2026-11-20", case_no="WP(C) 123/2024"), "month": "2026-11", "judges": []})
    )
    other = await client.post("/api/v1/cases", json={**CASE, "case_number": "CA 77/2025"})
    await client.post("/api/v1/roster", json=hearing(judge_ids, case_id=other.json()["id"]))

    found = (await client.get("/api/v1/roster", params={"case_id": CASE_ID})).json()
    assert [(h["hearing_date"], h["status"]) for h in found] == [
        ("2026-11-20", "scheduled"),
        ("2026-12-04", "scheduled"),
        ("2026-12-18", "rescheduled"),
        ("2027-01-11", "scheduled"),
    ]
    assert (await client.get("/api/v1/roster", params={"case_id": CASE_ID, "month": "2026-12"})).status_code == 422


async def test_older_rescheduled_hearings_take_the_earlier_time(
    client: AsyncClient, judge_ids: list[str], services: Any
) -> None:
    first = (await client.post("/api/v1/roster", json=hearing(judge_ids))).json()
    new = (
        await client.post(
            f"/api/v1/roster/{first['id']}/reschedule", json={"hearing_date": "2026-12-11", "start_time": "12:30"}
        )
    ).json()
    doc = services.db.collection(config.COLLECTION_ROSTER).document(new["id"])
    record = (await doc.get()).to_dict()
    record.pop("rescheduled_from_time")
    await doc.set(record)  # as rescheduled before the time was kept
    [listed] = (await client.get("/api/v1/roster", params={"date": "2026-12-11"})).json()
    assert listed["rescheduled_from_time"] == "10:30"


async def test_edit_a_hearing_and_refresh_the_case_details(client: AsyncClient, judge_ids: list[str]) -> None:
    first = (await client.post("/api/v1/roster", json=hearing(judge_ids))).json()
    await client.post("/api/v1/lawyers", json={"name": "Mr. C"})
    await client.put(
        f"/api/v1/cases/{CASE_ID}",
        json={**{k: v for k, v in CASE.items() if k != "case_number"}, "respondent_lawyers": [{"name": "Mr. C"}]},
    )
    change = {
        "court_no": " 3 ",
        "start_time": "14:00",
        "duration_minutes": 90,
        "judge_ids": judge_ids[:1],
        "causelist_type": "Review/Curative",
    }
    edited = await client.put(f"/api/v1/roster/{first['id']}", json=change)
    assert edited.status_code == 200, edited.text
    body = edited.json()
    assert (body["court_no"], body["start_time"], body["duration_minutes"], body["causelist_type"]) == (
        "3",
        "14:00",
        90,
        "Review/Curative",
    )
    assert [judge["name"] for judge in body["judges"]] == ["Surya Kant"]
    assert body["hearing_date"] == "2026-12-04" and body["respondent_advocates"] == ["Mr. C"]
    [listed] = (await client.get("/api/v1/roster", params={"date": "2026-12-04"})).json()
    assert listed["start_time"] == "14:00" and listed["id"] == first["id"]

    moved = (
        await client.post(
            f"/api/v1/roster/{first['id']}/reschedule", json={"hearing_date": "2026-12-11", "start_time": "10:30"}
        )
    ).json()
    assert (await client.put(f"/api/v1/roster/{first['id']}", json=change)).status_code == 409
    assert (await client.put("/api/v1/roster/nope", json=change)).status_code == 404
    high_court = (await client.post("/api/v1/judges", json={"name": "A. Rao", "court": "High Court"})).json()["id"]
    wrong = await client.put(f"/api/v1/roster/{moved['id']}", json={**change, "judge_ids": [high_court]})
    assert wrong.status_code == 422 and wrong.json()["code"] == "judge_not_in_court"


async def test_lead_judge_is_on_the_bench_and_listed_first(client: AsyncClient, judge_ids: list[str]) -> None:
    created = (await client.post("/api/v1/roster", json=hearing(judge_ids, lead_judge_id=judge_ids[1]))).json()
    assert created["judges"] == [
        {"id": judge_ids[1], "name": "Joymalya Bagchi", "is_lead": True},
        {"id": judge_ids[0], "name": "Surya Kant", "is_lead": False},
    ]
    off_bench = await client.post("/api/v1/roster", json=hearing(judge_ids[:1], lead_judge_id=judge_ids[1]))
    assert off_bench.status_code == 422

    change = {"court_no": "1", "start_time": "10:30", "duration_minutes": 30, "causelist_type": "Regular"}
    edited = await client.put(
        f"/api/v1/roster/{created['id']}", json={**change, "judge_ids": judge_ids, "lead_judge_id": judge_ids[0]}
    )
    assert [(j["name"], j["is_lead"]) for j in edited.json()["judges"]] == [
        ("Surya Kant", True),
        ("Joymalya Bagchi", False),
    ]
    no_lead = await client.put(f"/api/v1/roster/{created['id']}", json={**change, "judge_ids": judge_ids})
    assert not any(judge["is_lead"] for judge in no_lead.json()["judges"])
    moved = await client.post(
        f"/api/v1/roster/{created['id']}/reschedule", json={"hearing_date": "2026-12-11", "start_time": "10:30"}
    )
    assert moved.json()["judges"] == no_lead.json()["judges"]  # the bench, lead included, moves with it
