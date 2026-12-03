"""Copying the Streamlit app's saved Analyze Judgement results into this app's analyses."""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from scripts.migrate_streamlit_analyses import migrate
from tests.conftest import CASE_ID, make_pdf
from tests.fakes import FakeFirestore

# As the Streamlit app saved it (no case: only the user and the judgement's file name).
STREAMLIT_ANALYSIS = {
    "analysis_id": "a1b2c3",
    "uid": "u1",  # the signed-in test user
    "judgement_doc_id": "SIR Judgement.pdf",
    "judgement_filename": "SIR Judgement.pdf",
    "model": "Gemini 2.5 Flash Lite",
    "text": "Here is a critique of the judgment, structured as requested:\n\n# 1. Case Metadata and Indian Context",
    "created_at": "2026-07-16T11:39:37.979816",
}


async def _seed(db: Any, data: dict[str, Any] = STREAMLIT_ANALYSIS, source_id: str = "a1b2c3") -> None:
    await db.collection("judgement_analyses").document(source_id).set(data)


def _put_judgement(services: Any, filename: str = "SIR Judgement.pdf") -> None:
    folder = services.blob_store.root / "supreme-court" / CASE_ID / "documents" / "judgement"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / filename).write_bytes(make_pdf(["IN THE SUPREME COURT OF INDIA"]))


async def test_dry_run_finds_the_case_by_its_judgement_and_writes_nothing(services: Any, case: dict[str, Any]) -> None:
    _put_judgement(services)
    await _seed(services.db)
    report = await migrate(services.db, services.db, services.blob_store, apply=False)
    assert report.analyses[0].case_id == CASE_ID and report.analyses[0].result == "would copy"
    assert not [path for path in services.db.docs if path.startswith("analyses/")]


async def test_apply_copies_the_analysis_where_analyze_judgement_shows_it(
    client: AsyncClient, services: Any, case: dict[str, Any]
) -> None:
    _put_judgement(services)
    await _seed(services.db)
    assert (await migrate(services.db, services.db, services.blob_store, apply=True)).copied == 1

    response = await client.get(f"/api/v1/cases/{CASE_ID}/analyses", params={"judgement_filename": "SIR Judgement.pdf"})
    assert response.status_code == 200, response.text
    [analysis] = response.json()
    assert analysis["model_label"] == "Gemini 2.5 Flash Lite"
    assert analysis["created_at"] == "2026-07-16T11:39:37.979Z"
    assert analysis["text"].startswith("Here is a critique of the judgment")

    again = await migrate(services.db, services.db, services.blob_store, apply=True)
    assert again.copied == 0 and again.analyses[0].result == "already copied"
    assert "judgement_analyses/a1b2c3" in services.db.docs  # Streamlit's copy is untouched


async def test_without_the_judgement_in_a_case_it_is_skipped_unless_the_case_is_named(
    services: Any, case: dict[str, Any]
) -> None:
    await _seed(services.db)
    report = await migrate(services.db, services.db, services.blob_store, apply=True)
    assert "no case has 'SIR Judgement.pdf' in its Judgement folder" in (report.analyses[0].problem or "")

    named = await migrate(services.db, services.db, services.blob_store, apply=True, case_id=CASE_ID)
    assert named.copied == 1 and named.analyses[0].case_id == CASE_ID


async def test_an_unknown_case_name_stops_before_copying(services: Any) -> None:
    await _seed(services.db)
    with pytest.raises(SystemExit, match="no such case"):
        await migrate(services.db, services.db, services.blob_store, apply=True, case_id="wp-c-999-2030")


async def test_empty_analyses_are_skipped(services: Any, case: dict[str, Any]) -> None:
    await _seed(services.db, {**STREAMLIT_ANALYSIS, "text": "  "})
    report = await migrate(services.db, services.db, services.blob_store, apply=True, case_id=CASE_ID)
    assert report.copied == 0 and "missing its user, file name or text" in (report.analyses[0].problem or "")


async def test_source_can_be_another_firebase_project(services: Any, case: dict[str, Any]) -> None:
    _put_judgement(services)
    old_project = FakeFirestore()
    await _seed(old_project)
    assert (await migrate(old_project, services.db, services.blob_store, apply=True)).copied == 1
