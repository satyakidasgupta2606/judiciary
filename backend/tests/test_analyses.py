from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import upload

BASE_PATH = f"/api/v1/cases/{CASE_ID}"
JUDGEMENT_LINES = ["IN THE SUPREME COURT OF INDIA", "CIVIL ORIGINAL JURISDICTION"] + [
    f"Para {number}. Article 14 and Article 21 of the Constitution; the electoral roll revision is examined."
    for number in range(60)
]


@pytest.mark.parametrize("excerpt_chars", [1_000_000, 1500])
async def test_create_analysis_with_short_or_long_judgement_saves_analysis(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: Any, excerpt_chars: int
) -> None:
    monkeypatch.setattr(config, "JUDGEMENT_MAP_EXCERPT_CHARS", excerpt_chars)
    monkeypatch.setattr(config, "JUDGEMENT_MAP_EXCERPT_OVERLAP_CHARS", 100)
    accepted = await upload(client, "judgement", "SIR judgement.pdf", JUDGEMENT_LINES)
    await wait_job(client, accepted["job"]["id"])

    judgements = (await client.get(f"{BASE_PATH}/judgements")).json()
    assert judgements == [{"filename": "SIR judgement.pdf"}]

    response = await client.post(
        f"{BASE_PATH}/analyses", json={"judgement_filename": "SIR judgement.pdf", "model_id": "gpt-4.1"}
    )
    assert response.status_code == 202, response.text
    job = await wait_job(client, response.json()["id"])
    assert job["status"] == "done", job
    analysis_id = job["result"]["analysis_id"]
    if excerpt_chars < 10_000:  # map-reduce: progress counted excerpts + the final synthesis
        assert job["progress"]["total"] > 2
        assert ("gpt-4.1", 2048, 0.0) in services.model_factory.calls  # map model: notes, no creativity

    analyses = (await client.get(f"{BASE_PATH}/analyses", params={"judgement_filename": "SIR judgement.pdf"})).json()
    assert [analysis["id"] for analysis in analyses] == [analysis_id] and analyses[0]["model_label"] == "GPT-4.1"
    stored = services.db.docs[f"analyses/{analysis_id}"]
    assert stored["user_id"] == "u1" and stored["case_id"] == CASE_ID and stored["model_label"] == "GPT-4.1"
    pdf = await client.get(f"{BASE_PATH}/analyses/{analysis_id}/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")

    other_user = await client.get(
        f"{BASE_PATH}/analyses/{analysis_id}", headers={"Authorization": "Bearer u2:x@court.in"}
    )
    assert other_user.status_code == 404
    assert (await client.delete(f"{BASE_PATH}/analyses/{analysis_id}")).status_code == 204


async def test_create_analysis_with_unknown_file_returns_404(client: AsyncClient, case: dict[str, Any]) -> None:
    response = await client.post(
        f"{BASE_PATH}/analyses", json={"judgement_filename": "nope.pdf", "model_id": "gpt-4.1"}
    )
    assert response.status_code == 404 and response.json()["code"] == "judgement_not_found"


async def test_create_analysis_with_unconfigured_model_returns_503(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    from app.llm.models import ProviderModelFactory

    services.model_factory = ProviderModelFactory()  # groq key not set in tests
    await upload(client, "judgement", "j.pdf", JUDGEMENT_LINES[:5])
    response = await client.post(f"{BASE_PATH}/analyses", json={"judgement_filename": "j.pdf", "model_id": "qwen3-32b"})
    assert response.status_code == 503 and response.json()["code"] == "model_not_configured"
