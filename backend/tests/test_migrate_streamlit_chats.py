"""Copying the Streamlit app's saved Ask AI conversations into this app's threads."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from httpx import AsyncClient

from scripts.migrate_streamlit_chats import ExportSource, migrate, pair_turns, to_utc_iso
from tests.conftest import CASE_ID
from tests.fakes import FakeFirestore

# As the Streamlit app saved it: chat_history/{uid}__{case number with / -> -}
STREAMLIT_THREAD = {
    "uid": "u1",
    "case_number": "WP(C) 123/2024",  # the test case
    "updated_at": "2026-07-20T09:05:00.000000",
    "turns": [
        {
            "role": "user",
            "content": "Does the SIR notification violate Article 14?",
            "ts": "2026-07-20T09:00:00.123456",
        },
        {
            "role": "assistant",
            "content": "IN THE COURT OF THE HON'BLE SUPREME COURT OF INDIA ...",
            "ts": "2026-07-20T09:01:30.000000",
            "model": "Gemini 2.5 Pro",
        },
        {"role": "user", "content": "And Article 21?", "ts": "2026-07-20T09:03:00.000000"},
        {"role": "assistant", "content": "Article 21 ...", "ts": "2026-07-20T09:04:00.000000"},
        {"role": "user", "content": "Unanswered question", "ts": "2026-07-20T09:05:00.000000"},
    ],
}


async def _seed(db: Any, source_id: str, data: dict[str, Any]) -> None:
    await db.collection("chat_history").document(source_id).set(data)


def test_to_utc_iso_matches_this_apps_timestamps() -> None:
    assert to_utc_iso("2026-07-20T09:00:00.123456", fallback=None) == "2026-07-20T09:00:00.123Z"  # type: ignore[arg-type]


def test_pair_turns_pairs_questions_with_answers_and_counts_unanswered() -> None:
    pairs, unanswered = pair_turns(STREAMLIT_THREAD["turns"], STREAMLIT_THREAD["updated_at"])  # type: ignore[arg-type]
    assert [(pair.question, pair.model_label) for pair in pairs] == [
        ("Does the SIR notification violate Article 14?", "Gemini 2.5 Pro"),
        ("And Article 21?", None),
    ]
    assert unanswered == 1


async def test_dry_run_writes_nothing(services: Any, case: dict[str, Any]) -> None:
    await _seed(services.db, "u1__WP(C) 123-2024", STREAMLIT_THREAD)
    report = await migrate(services.db, services.db, apply=False)
    assert report.threads[0].case_id == CASE_ID and report.threads[0].pair_count == 2
    assert not [path for path in services.db.docs if path.startswith("threads/")]


async def test_apply_copies_pairs_into_the_cases_conversation(
    client: AsyncClient, services: Any, case: dict[str, Any]
) -> None:
    await _seed(services.db, "u1__WP(C) 123-2024", STREAMLIT_THREAD)  # u1: the signed-in test user
    report = await migrate(services.db, services.db, apply=True)
    assert report.copied == 2

    # The signed-in test user sees them in Ask AI (the API lists newest first), with answer and model.
    response = await client.get(f"/api/v1/cases/{CASE_ID}/turns")
    assert response.status_code == 200, response.text
    turns = list(reversed(response.json()["items"]))
    assert [turn["question"] for turn in turns] == ["Does the SIR notification violate Article 14?", "And Article 21?"]
    assert turns[0]["answer"].startswith("IN THE COURT") and turns[0]["model_label"] == "Gemini 2.5 Pro"
    assert turns[0]["created_at"] == "2026-07-20T09:00:00.123Z" and turns[0]["sources"] == []

    # Running again copies nothing new, and the Streamlit document is untouched.
    again = await migrate(services.db, services.db, apply=True)
    assert again.copied == 0 and again.threads[0].already_copied == 2
    assert "chat_history/u1__WP(C) 123-2024" in services.db.docs


async def test_threads_for_unknown_cases_or_without_a_case_are_skipped(services: Any) -> None:
    await _seed(services.db, "u1__WP(C) 999-2030", {**STREAMLIT_THREAD, "case_number": "WP(C) 999/2030"})
    await _seed(services.db, "u1__general", {**STREAMLIT_THREAD, "case_number": None})
    report = await migrate(services.db, services.db, apply=True)
    problems = " | ".join(thread.problem or "" for thread in report.threads)
    assert "create it under Case" in problems and "no case number" in problems
    assert report.copied == 0


async def test_source_can_be_another_firebase_project(services: Any, case: dict[str, Any]) -> None:
    old_project = FakeFirestore()
    await _seed(old_project, "u1__WP(C) 123-2024", STREAMLIT_THREAD)
    report = await migrate(old_project, services.db, apply=True)
    assert report.copied == 2
    assert any(path.startswith(f"threads/u1__{CASE_ID}/turns/") for path in services.db.docs)


async def test_source_can_be_an_export_folder(services: Any, case: dict[str, Any], tmp_path: Path) -> None:
    """After the Streamlit collections were deleted from Firestore, an earlier export still has them."""
    (tmp_path / "data").mkdir()
    exported = [{"id": "u1__WP(C) 123-2024", "path": "chat_history/u1__WP(C) 123-2024", "data": STREAMLIT_THREAD}]
    (tmp_path / "data" / "chat_history.json").write_text(json.dumps(exported), encoding="utf-8")
    report = await migrate(ExportSource(tmp_path), services.db, apply=True)
    assert report.copied == 2
    assert any(path.startswith(f"threads/u1__{CASE_ID}/turns/") for path in services.db.docs)
    assert [collection.id async for collection in ExportSource(tmp_path).collections()] == ["chat_history"]
