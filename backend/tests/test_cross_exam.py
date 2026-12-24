"""Court Room -> Cross Exam: the Lead Judge starts it (a witness, one advocate); the advocate
asks (own words or the AI's); the witness answers by their link (no sign-in, never AI); it goes
into Court Proceedings."""

from __future__ import annotations

import json
from typing import Any

from httpx import AsyncClient

from app.api.v1.routes import witness_link
from tests.conftest import CASE_ID
from tests.test_court_room import argument, bench, fresh_join_limits, hearing_link, signed_in

__all__ = ["bench", "fresh_join_limits", "hearing_link"]  # pytest fixtures, used by name

WITNESSES = f"/api/v1/cases/{CASE_ID}/witnesses"
Q1 = "00000000-0000-0000-0000-0000000000a1"
Q2 = "00000000-0000-0000-0000-0000000000a2"
A1 = "00000000-0000-0000-0000-0000000000b1"


async def start(client: AsyncClient, hearing_id: str, examiner: str = "Mr. B") -> dict[str, Any]:
    witness = (await client.post(WITNESSES, json={"name": "Sita Devi", "age": 62})).json()
    started = await client.post(
        f"/api/v1/court-room/hearings/{hearing_id}/cross-exam",
        json={"witness_id": witness["id"], "examiner_name": examiner},
    )
    assert started.status_code == 200, started.text
    return dict(started.json())


async def test_the_lead_judge_starts_a_cross_exam_and_only_they_get_the_witness_link(
    client: AsyncClient, hearing_link: tuple[str, str]
) -> None:
    hearing_id, token = hearing_link
    witness_link.witness_rate_limiter._hits.clear()
    wrong = await client.post(
        f"/api/v1/court-room/hearings/{hearing_id}/cross-exam",
        json={"witness_id": "nobody", "examiner_name": "Mr. B"},
    )
    assert wrong.status_code == 404 and wrong.json()["code"] == "witness_not_found"
    exam = await start(client, hearing_id)
    assert (exam["witness_name"], exam["examiner_name"], exam["examiner_side"]) == ("Sita Devi", "Mr. B", "respondent")
    assert exam["witness_link_token"].startswith(f"{token}.")
    lead_view = (await client.get(f"/api/v1/court-room/hearings/{hearing_id}")).json()
    assert lead_view["cross_exam"]["witness_link_token"] == exam["witness_link_token"]
    async with signed_in(client, "a1", "a@bar.in") as advocate:
        shown = (await advocate.get(f"/api/v1/join/{token}")).json()["cross_exam"]
        assert shown["witness_name"] == "Sita Devi" and shown["witness_link_token"] is None  # not for others
    async with signed_in(client, "j2", "bagchi@court.in") as judge:
        other = await judge.post(
            f"/api/v1/court-room/hearings/{hearing_id}/cross-exam",
            json={"witness_id": exam["witness_id"], "examiner_name": "Mr. A"},
        )
        assert other.status_code == 404  # only the Lead Judge
    not_on_case = await client.post(
        f"/api/v1/court-room/hearings/{hearing_id}/cross-exam",
        json={"witness_id": exam["witness_id"], "examiner_name": "Someone Else"},
    )
    assert not_on_case.json()["code"] == "examiner_not_on_case"


async def test_only_the_examiner_asks_the_witness_answers_by_link_and_it_goes_on_record(
    client: AsyncClient, hearing_link: tuple[str, str]
) -> None:
    hearing_id, token = hearing_link
    witness_link.witness_rate_limiter._hits.clear()
    exam = await start(client, hearing_id)
    link = exam["witness_link_token"]
    async with signed_in(client, "a1", "a@bar.in") as petitioner, signed_in(client, "a2", "b@bar.in") as examiner:
        refused = await petitioner.post(f"/api/v1/join/{token}/cross-exam/questions", **argument(Q1, "Were you there?"))
        assert refused.status_code == 403 and refused.json()["code"] == "not_examiner"
        asked = await examiner.post(f"/api/v1/join/{token}/cross-exam/questions", **argument(Q1, "Were you there?"))
        assert asked.status_code == 200, asked.text
        question = asked.json()["items"][-1]
        assert (question["kind"], question["exam_id"], question["author_name"]) == (
            "cross_question",
            exam["id"],
            "Mr. B",
        )

        # The witness: no sign-in; a wrong link is refused.
        assert (await client.get(f"/api/v1/witness/{token}.notthesecretnotthesecret")).status_code == 404
        view = (await client.get(f"/api/v1/witness/{link}")).json()
        assert view["is_running"] and view["witness_name"] == "Sita Devi"
        assert [item["text"] for item in view["items"]] == ["Were you there?"]
        answered = await client.post(f"/api/v1/witness/{link}/answers", json={"id": A1, "text": "Yes, I was."})
        assert answered.status_code == 200, answered.text
        reply = answered.json()["items"][-1]
        assert (reply["kind"], reply["author_side"], reply["is_ai"]) == ("cross_answer", "witness", False)

        # After it ends the witness can't answer and the advocate can't ask.
        await client.post(f"/api/v1/court-room/hearings/{hearing_id}/cross-exam/end")
        assert not (await client.get(f"/api/v1/witness/{link}")).json()["is_running"]
        late = await client.post(f"/api/v1/witness/{link}/answers", json={"id": Q2, "text": "More."})
        assert late.status_code == 409
        late_q = await examiner.post(f"/api/v1/join/{token}/cross-exam/questions", **argument(Q2, "And then?"))
        assert late_q.json()["code"] == "no_cross_exam"

        filename = (await client.post(f"/api/v1/court-room/hearings/{hearing_id}/end")).json()["record_filename"]
        text = (await petitioner.get(f"/api/v1/join/{token}/documents/court-proceedings/{filename}")).text
        heading = text.index("CROSS-EXAMINATION OF SITA DEVI")
        assert (
            heading
            < text.index("Mr. B (advocate for the respondent):\nWere you there?")
            < text.index("Sita Devi (witness):\nYes, I was.")
        )


async def test_the_ai_asks_for_the_examiner_and_the_witness_hears_only_the_cross_exam(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    from app.services.cross_exam import CrossExamService

    hearing_id, token = hearing_link
    exam = await start(client, hearing_id)
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    services.model_factory.reply = "Is it not correct that you reached at 9 pm?"
    hub_id, keep = await CrossExamService(services).witness_events(exam["witness_link_token"])
    assert hub_id == hearing_id
    assert not keep({"type": "argument", "argument": {"exam_id": None}})  # the arguments stay private
    assert not keep({"type": "message"}) and not keep({"type": "rtc_peer"})
    assert keep({"type": "speaking", "name": "Mr. B"}) and not keep({"type": "speaking", "name": "Mr. A"})
    async with signed_in(client, "a2", "b@bar.in") as examiner:
        made = await examiner.post(
            f"/api/v1/join/{token}/cross-exam/questions/ai", json={"id": Q1, "model_id": model_id}
        )
        assert made.status_code == 200, made.text
        question = made.json()["items"][-1]
        assert question["is_ai"] and question["status"] == "made" and question["kind"] == "cross_question"
        assert question["text"] == "Is it not correct that you reached at 9 pm?"
        assert keep({"type": "argument", "argument": question})
        prompt = (await examiner.get(f"/api/v1/join/{token}/arguments/{question['id']}/prompt")).json()
        assert "cross-examining the witness Sita Devi" in json.dumps(prompt)
