# ruff: noqa: F811  (the Court Room fixtures, imported for these tests)
"""Court Room: the bench's questions (Human judges and the AI judge), advocates replying one at a
time, and the judges' Order."""

from __future__ import annotations

import json
from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.services.hearing_events import hearing_hub
from tests.test_court_room import argument, bench, fresh_join_limits, hearing_link, signed_in  # noqa: F401

QUESTION = "00000000-0000-0000-0000-0000000000{:02d}"


def qid(number: int) -> str:
    return QUESTION.format(number)


async def never_gone() -> bool:
    return False


async def test_a_judge_asks_everyone_and_advocates_reply_one_at_a_time(
    client: AsyncClient, hearing_link: tuple[str, str]
) -> None:
    hearing_id, token = hearing_link
    stream = hearing_hub.listen(hearing_id, never_gone)
    await anext(stream)  # hello
    async with (
        signed_in(client, "a1", "a@bar.in") as mr_a,
        signed_in(client, "b1", "b@bar.in") as mr_b,
        signed_in(client, "j2", "bagchi@court.in") as judge,
    ):
        asked = await judge.post(
            f"/api/v1/join/{token}/bench/questions", json={"id": qid(1), "text": "Why was Aadhaar excluded?"}
        )
        assert asked.status_code == 200, asked.text
        question = asked.json()["items"][0]
        assert (question["kind"], question["pane"], question["author_name"], question["to_name"]) == (
            "question",
            "human",
            "Joymalya Bagchi",
            None,
        )
        pushed = json.loads((await anext(stream)).removeprefix("data: "))
        assert pushed["type"] == "bench" and pushed["item"]["text"] == "Why was Aadhaar excluded?"

        # Advocates don't ask, and can't reply without the turn.
        refused = await mr_a.post(f"/api/v1/join/{token}/bench/questions", json={"id": qid(2), "text": "Hm?"})
        assert refused.status_code == 403
        early = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question['id']}/replies", json={"id": qid(3), "text": "Early."}
        )
        assert early.status_code == 409 and early.json()["code"] == "not_your_turn"

        # Mr. A presses Reply first: Mr. B waits.
        took = await mr_a.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")
        assert took.json()["items"][0]["replying"]["name"] == "Mr. A"
        busy = await mr_b.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")
        assert busy.status_code == 409 and "Mr. A is replying" in busy.json()["message"]
        assert (await judge.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")).status_code == 403

        replied = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question['id']}/replies",
            json={"id": qid(4), "text": "It is not proof of citizenship, My Lords."},
        )
        items = replied.json()["items"]
        assert items[0]["replying"] is None  # the turn is free again
        assert (items[1]["kind"], items[1]["question_id"], items[1]["author_name"]) == (
            "reply",
            question["id"],
            "Mr. A",
        )

        # Then Mr. B, one at a time.
        await mr_b.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")
        await mr_b.delete(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")  # changed his mind
        assert (await mr_a.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")).status_code == 200
    await stream.aclose()


async def test_a_question_for_one_advocate_is_theirs_alone(client: AsyncClient, hearing_link: tuple[str, str]) -> None:
    _, token = hearing_link
    async with signed_in(client, "a1", "a@bar.in") as mr_a, signed_in(client, "b1", "b@bar.in") as mr_b:
        asked = await client.post(
            f"/api/v1/join/{token}/bench/questions",
            json={"id": qid(1), "text": "Mr. B, how many were deleted?", "to_name": "Mr. B"},
        )
        question = asked.json()["items"][0]
        assert question["to_name"] == "Mr. B"
        not_yours = await mr_a.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")
        assert not_yours.status_code == 403 and not_yours.json()["code"] == "not_for_you"
        assert (await mr_b.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")).status_code == 200
    human = (await client.get(f"/api/v1/join/{token}/bench")).json()["items"][0]
    no_prompt = await client.get(f"/api/v1/join/{token}/bench/{human['id']}/prompt")
    assert no_prompt.status_code == 404  # a judge's own question has no AI prompt
    unknown = await client.post(
        f"/api/v1/join/{token}/bench/questions", json={"id": qid(2), "text": "?", "to_name": "Nobody"}
    )
    assert unknown.status_code == 422


async def test_an_unused_turn_runs_out(
    client: AsyncClient, hearing_link: tuple[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    _, token = hearing_link
    asked = await client.post(f"/api/v1/join/{token}/bench/questions", json={"id": qid(1), "text": "Anyone?"})
    question_id = asked.json()["items"][0]["id"]
    monkeypatch.setattr(config, "REPLY_TURN_MAX_MINUTES", -1)  # turns end at once
    async with signed_in(client, "a1", "a@bar.in") as mr_a, signed_in(client, "b1", "b@bar.in") as mr_b:
        await mr_a.post(f"/api/v1/join/{token}/bench/questions/{question_id}/turn")
        thread = (await mr_b.get(f"/api/v1/join/{token}/bench")).json()
        assert thread["items"][0]["replying"] is None  # Mr. A's turn ran out
        assert (await mr_b.post(f"/api/v1/join/{token}/bench/questions/{question_id}/turn")).status_code == 200


async def test_the_ai_judge_asks_and_an_advocate_gets_an_ai_draft_to_edit(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    hearing_id, token = hearing_link
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    await client.get(f"/api/v1/court-room/hearings/{hearing_id}")  # the Lead Judge is in court
    services.model_factory.reply = "Counsel, what notice did the deleted electors get [1]?"
    async with signed_in(client, "j2", "bagchi@court.in") as judge, signed_in(client, "a1", "a@bar.in") as mr_a:
        asked = await judge.post(
            f"/api/v1/join/{token}/bench/questions/ai", json={"id": qid(1), "model_id": model_id, "to_name": "Mr. A"}
        )
        assert asked.status_code == 200, asked.text
        question = asked.json()["items"][0]
        assert (question["pane"], question["is_ai"], question["status"], question["to_name"]) == (
            "ai",
            True,
            "made",
            "Mr. A",
        )
        assert question["text"] == "Counsel, what notice did the deleted electors get [1]?"
        assert (
            await mr_a.post(f"/api/v1/join/{token}/bench/questions/ai", json={"id": qid(2), "model_id": model_id})
        ).status_code == 403

        # What the AI judge was given: for everyone in the hearing.
        prompt = await mr_a.get(f"/api/v1/join/{token}/bench/{question['id']}/prompt")
        assert prompt.status_code == 200, prompt.text
        assert "put the bench's questions to counsel" in prompt.json()["messages"][0]["content"]
        assert "Mr. A, counsel in the case" in prompt.json()["messages"][0]["content"]
        passages = await mr_a.get(f"/api/v1/join/{token}/bench/{question['id']}/passages")
        assert passages.status_code == 200 and "items" in passages.json()

        # Mr. A takes the turn, has the AI draft his reply, edits it, and sends it.
        no_turn = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question['id']}/replies/draft", json={"model_id": model_id}
        )
        assert no_turn.status_code == 409
        await mr_a.post(f"/api/v1/join/{token}/bench/questions/{question['id']}/turn")
        services.model_factory.reply = "My Lords, notice was given under Rule 21A [1]."
        draft = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question['id']}/replies/draft", json={"model_id": model_id}
        )
        assert draft.status_code == 200, draft.text
        assert draft.json()["text"] == "My Lords, notice was given under Rule 21A [1]."
        thread = (await mr_a.get(f"/api/v1/join/{token}/bench")).json()
        assert len(thread["items"]) == 1  # a draft is not sent until he sends it
        sent = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question['id']}/replies",
            json={"id": qid(3), "text": draft.json()["text"] + " The list is public."},
        )
        reply = sent.json()["items"][1]
        assert reply["pane"] == "ai" and reply["text"].endswith("The list is public.")


async def test_judges_draft_the_order_and_dont_argue(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    hearing_id, token = hearing_link
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    await client.get(f"/api/v1/court-room/hearings/{hearing_id}")
    services.model_factory.reply = "1. Heard counsel. 2. List on [date]."
    async with signed_in(client, "a1", "a@bar.in") as mr_a, signed_in(client, "j2", "bagchi@court.in") as judge:
        await mr_a.post(f"/api/v1/join/{token}/arguments", **argument(qid(1), "The revision is arbitrary."))
        asked = await judge.post(f"/api/v1/join/{token}/bench/questions", json={"id": qid(2), "text": "Basis?"})
        question_id = asked.json()["items"][0]["id"]
        await mr_a.post(f"/api/v1/join/{token}/bench/questions/{question_id}/turn")
        await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question_id}/replies", json={"id": qid(3), "text": "Article 326."}
        )

        no_argue = await judge.post(f"/api/v1/join/{token}/arguments/ai", json={"id": qid(4), "model_id": model_id})
        assert no_argue.status_code == 403 and no_argue.json()["code"] == "judges_do_not_argue"
        refused = await mr_a.post(f"/api/v1/join/{token}/order/draft", json={"model_id": model_id})
        assert refused.status_code == 403  # the order is the bench's

        draft = await judge.post(f"/api/v1/join/{token}/order/draft", json={"model_id": model_id})
        assert draft.status_code == 200, draft.text
        assert draft.json()["text"] == "1. Heard counsel. 2. List on [date]."
        # The judge edits it and saves it in Order (the judges' Arguments box).
        await judge.post(f"/api/v1/join/{token}/arguments", **argument(qid(5), "1. Heard counsel. 2. List on 5 Jan."))

    ended = (await client.post(f"/api/v1/court-room/hearings/{hearing_id}/end")).json()
    async with signed_in(client, "a1", "a@bar.in") as mr_a:
        record = (await mr_a.get(f"/api/v1/join/{token}/documents/court-proceedings/{ended['record_filename']}")).text
    arguments_at = record.index("ARGUMENTS\n")
    questions_at = record.index("QUESTIONS FROM THE BENCH\n")
    order_at = record.index("ORDER\n")
    assert arguments_at < record.index("The revision is arbitrary.") < questions_at
    assert questions_at < record.index("(judge, to all counsel) Basis?") < record.index("Article 326.") < order_at
    assert "  Reply [" in record
    assert order_at < record.index("List on 5 Jan.")


async def test_an_advocates_words_are_shown_live_until_the_argument_is_saved(
    client: AsyncClient, hearing_link: tuple[str, str]
) -> None:
    hearing_id, token = hearing_link
    stream = hearing_hub.listen(hearing_id, never_gone)
    await anext(stream)  # hello
    async with signed_in(client, "a1", "a@bar.in") as mr_a, signed_in(client, "j2", "bagchi@court.in") as judge:
        live = await mr_a.put(f"/api/v1/join/{token}/speaking", json={"text": "My Lords, the revision"})
        assert live.status_code == 204, live.text
        event = json.loads((await anext(stream)).removeprefix("data: "))
        assert (event["type"], event["name"], event["side"], event["text"]) == (
            "speaking",
            "Mr. A",
            "petitioner",
            "My Lords, the revision",
        )
        assert "_t" not in event  # the hub's own clock stays private

        # A page opened mid-speech sees the words at once.
        late = hearing_hub.listen(hearing_id, never_gone)
        await anext(late)  # hello
        assert json.loads((await anext(late)).removeprefix("data: "))["text"] == "My Lords, the revision"
        await late.aclose()

        # Judges don't argue.
        assert (await judge.put(f"/api/v1/join/{token}/speaking", json={"text": "Hm"})).status_code == 403

        # Saving the argument ends the live words.
        await mr_a.post(f"/api/v1/join/{token}/arguments", **argument(qid(1), "My Lords, the revision is arbitrary."))
        assert json.loads((await anext(stream)).removeprefix("data: "))["type"] == "argument"
        ended = json.loads((await anext(stream)).removeprefix("data: "))
        assert (ended["type"], ended["name"], ended["text"]) == ("speaking", "Mr. A", None)
        assert hearing_hub.current_speaking(hearing_id) == []

        # Stopping without saving (empty text) ends them too.
        await mr_a.put(f"/api/v1/join/{token}/speaking", json={"text": "Then"})
        await anext(stream)
        await mr_a.put(f"/api/v1/join/{token}/speaking", json={"text": ""})
        assert json.loads((await anext(stream)).removeprefix("data: "))["text"] is None
    await stream.aclose()


async def test_live_words_left_behind_go_stale(
    client: AsyncClient, hearing_link: tuple[str, str], monkeypatch: pytest.MonkeyPatch
) -> None:
    hearing_id, token = hearing_link
    async with signed_in(client, "a1", "a@bar.in") as mr_a:
        await mr_a.put(f"/api/v1/join/{token}/speaking", json={"text": "My Lords"})
    assert len(hearing_hub.current_speaking(hearing_id)) == 1
    monkeypatch.setattr(config, "SPEAKING_STALE_SECONDS", -1)  # the speaker's page closed long ago
    assert hearing_hub.current_speaking(hearing_id) == []


async def test_the_ai_answers_for_an_advocate_at_once_taking_and_freeing_the_turn(
    client: AsyncClient, hearing_link: tuple[str, str], services: Any
) -> None:
    hearing_id, token = hearing_link
    model_id = (await client.get("/api/v1/meta")).json()["default_model_id"]
    await client.get(f"/api/v1/court-room/hearings/{hearing_id}")  # the Lead Judge is in court
    asked = await client.post(f"/api/v1/join/{token}/bench/questions", json={"id": qid(1), "text": "Basis?"})
    question_id = asked.json()["items"][0]["id"]
    stream = hearing_hub.listen(hearing_id, never_gone)
    await anext(stream)  # hello
    services.model_factory.reply = "My Lords, the basis is Article 326 and the 24 June order."
    async with signed_in(client, "a1", "a@bar.in") as mr_a, signed_in(client, "b1", "b@bar.in") as mr_b:
        answered = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question_id}/replies/ai",
            json={"id": qid(2), "model_id": model_id},
        )
        assert answered.status_code == 200, answered.text
        question, reply = answered.json()["items"]
        assert question["replying"] is None  # the turn is free again
        assert (reply["kind"], reply["author_name"], reply["is_ai"], reply["status"]) == (
            "reply",
            "Mr. A",
            True,
            "made",
        )
        assert reply["text"] == "My Lords, the basis is Article 326 and the 24 June order."
        assert reply["question_id"] == question_id and reply["model_label"]

        # Everyone saw the turn taken, the AI writing, the answer, and the turn freed.
        events = [json.loads((await anext(stream)).removeprefix("data: "))["item"] for _ in range(4)]
        assert events[0]["replying"]["name"] == "Mr. A"
        assert (events[1]["status"], events[2]["status"]) == ("writing", "made")
        assert events[3]["replying"] is None

        # Its prompt: for Mr. A and the Lead Judge, not the other side.
        mine = await mr_a.get(f"/api/v1/join/{token}/bench/{reply['id']}/prompt")
        assert mine.status_code == 200
        assert "You answer, for Mr. A, counsel for the petitioner" in mine.json()["messages"][0]["content"]
        assert (await client.get(f"/api/v1/join/{token}/bench/{reply['id']}/prompt")).status_code == 200
        theirs = await mr_b.get(f"/api/v1/join/{token}/bench/{reply['id']}/passages")
        assert theirs.status_code == 403

        # One at a time: while Mr. B holds the turn, Mr. A's AI waits.
        await mr_b.post(f"/api/v1/join/{token}/bench/questions/{question_id}/turn")
        busy = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question_id}/replies/ai",
            json={"id": qid(3), "model_id": model_id},
        )
        assert busy.status_code == 409 and "Mr. B is replying" in busy.json()["message"]

        # A failure is shown, and the turn is freed all the same.
        await mr_b.delete(f"/api/v1/join/{token}/bench/questions/{question_id}/turn")
        services.model_factory.error = RuntimeError("provider down")
        failed = await mr_a.post(
            f"/api/v1/join/{token}/bench/questions/{question_id}/replies/ai",
            json={"id": qid(4), "model_id": model_id},
        )
        services.model_factory.error = None
        items = failed.json()["items"]
        assert items[-1]["status"] == "failed" and items[-1]["error"]
        assert items[0]["replying"] is None
    await stream.aclose()
