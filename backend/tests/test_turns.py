from __future__ import annotations

import json
import uuid
from typing import Any

import httpx
import pytest
from httpx import AsyncClient

from app.core.errors import AppError
from app.services import chat as chat_module
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload

BASE_PATH = f"/api/v1/cases/{CASE_ID}"


def parse_events(body: str) -> list[dict[str, Any]]:
    events = []
    for frame in body.split("\n\n"):
        line = next((line for line in frame.split("\n") if line.startswith("data: ")), None)
        if line:
            events.append(json.loads(line[6:]))
    return events


def build_turn(**overrides: Any) -> dict[str, Any]:
    return {
        "turn_id": str(uuid.uuid4()),
        "question": "Draft an interim order on the electoral roll revision.",
        "model_id": "gemini-2.5-flash-lite",
        "categories": ["court-proceedings", "orders"],
        "material_mode": "search",  # these tests exercise search; test_material covers the others
        **overrides,
    }


async def test_stream_turn_with_sources_streams_saves_and_exports(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])

    body = build_turn()
    response = await client.post(f"{BASE_PATH}/turns/stream", json=body)
    assert response.status_code == 200 and response.headers["content-type"].startswith("text/event-stream")
    events = parse_events(response.text)
    event_types = [event["type"] for event in events]
    assert event_types[0] == "status" and "sources" in event_types and event_types[-1] == "done"
    sources = next(event for event in events if event["type"] == "sources")["sources"]
    assert sources and sources[0]["filename"] == "Day 1.pdf" and sources[0]["citation_number"] == 1
    answer = "".join(event["text"] for event in events if event["type"] == "token")
    assert answer == services.model_factory.reply
    turn = events[-1]["turn"]
    assert turn["id"] == uuid.UUID(body["turn_id"]).hex and turn["model_label"] == "Gemini 2.5 Flash Lite"
    assert turn["created_at"].endswith("Z")
    # Model client built with the chat output cap + chat temperature.
    assert services.model_factory.calls[-1] == ("gemini-2.5-flash-lite", 2048, 0.2)

    turns = (await client.get(f"{BASE_PATH}/turns")).json()
    assert [item["question"] for item in turns["items"]] == [body["question"]]
    turn_id = turns["items"][0]["id"]
    pdf = await client.get(f"{BASE_PATH}/turns/{turn_id}/pdf")
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF-")

    usage = (await client.get("/api/v1/me/usage")).json()
    kinds = sorted(call["kind"] for call in usage["recent_calls"])
    assert usage["call_count"] == 3 and kinds == ["chat", "document_embedding", "query_embedding"]

    assert (await client.delete(f"{BASE_PATH}/turns/{turn_id}")).status_code == 204
    assert (await client.get(f"{BASE_PATH}/turns")).json()["items"] == []


async def test_stream_turn_with_reused_turn_id_returns_409(client: AsyncClient, case: dict[str, Any]) -> None:
    body = build_turn()
    await client.post(f"{BASE_PATH}/turns/stream", json=body)
    response = await client.post(f"{BASE_PATH}/turns/stream", json=body)
    assert response.status_code == 409 and response.json()["code"] == "duplicate_turn"


async def test_list_turns_with_cursor_returns_older_pages(client: AsyncClient, case: dict[str, Any]) -> None:
    for number in range(3):
        response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(question=f"question {number}"))
        assert parse_events(response.text)[-1]["type"] == "done"
    page = (await client.get(f"{BASE_PATH}/turns", params={"limit": 2})).json()
    assert [item["question"] for item in page["items"]] == ["question 2", "question 1"] and page["next_cursor"]
    older = (await client.get(f"{BASE_PATH}/turns", params={"limit": 2, "cursor": page["next_cursor"]})).json()
    assert [item["question"] for item in older["items"]] == ["question 0"] and older["next_cursor"] is None
    # There is no "clear the whole conversation": only one question and answer at a time.
    assert (await client.delete(f"{BASE_PATH}/turns")).status_code == 405
    assert len((await client.get(f"{BASE_PATH}/turns")).json()["items"]) == 3


async def test_stream_turn_with_invalid_input_fails_before_streaming(client: AsyncClient, case: dict[str, Any]) -> None:
    response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(model_id="gpt-9"))
    assert response.status_code == 422 and response.json()["code"] == "unknown_model"
    response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(categories=["secrets"]))
    assert response.status_code == 422 and response.json()["code"] == "unknown_category"
    response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(chunk_count=999))
    assert response.status_code == 422


async def test_stream_turn_when_retrieval_fails_sends_error_event_and_saves_nothing(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    async def fail_search(*args: Any, **kwargs: Any) -> Any:
        raise RuntimeError("provider down")

    services.vector_store.search = fail_search
    response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn())
    assert parse_events(response.text)[-1] == {
        "type": "error",
        "code": "stream_failed",
        "message": "The answer stopped unexpectedly. Please try again.",
    }
    assert (await client.get(f"{BASE_PATH}/turns")).json()["items"] == []


async def test_stream_turn_over_rate_limit_returns_429(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    services.llm_rate_limiter.limit = 1
    await client.post(f"{BASE_PATH}/turns/stream", json=build_turn())
    response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn())
    assert response.status_code == 429 and response.headers["Retry-After"]


@pytest.mark.parametrize(
    ("error", "code"),
    [
        (TimeoutError("slow"), "model_unavailable"),
        (httpx.ConnectTimeout("no route"), "model_unavailable"),
        (ValueError("our bug"), "stream_failed"),
        (AppError(409, "turn_exists", "Already asked."), "turn_exists"),
    ],
)
def test_build_error_event_with_failure_returns_matching_code(error: Exception, code: str) -> None:
    event = chat_module._build_error_event(error)
    assert event["type"] == "error" and event["code"] == code and event["message"]


async def test_the_prompt_sent_is_kept_shown_and_deleted_with_the_answer(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    await wait_job(client, (await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES))["job"]["id"])
    first = build_turn(question="First question?")
    await client.post(f"{BASE_PATH}/turns/stream", json=first)
    second = build_turn(question="Second question?")
    done = parse_events((await client.post(f"{BASE_PATH}/turns/stream", json=second)).text)[-1]
    assert done["turn"]["has_prompt"] is True
    turn_id = uuid.UUID(second["turn_id"]).hex

    prompt = (await client.get(f"{BASE_PATH}/turns/{turn_id}/prompt")).json()
    roles = [message["role"] for message in prompt["messages"]]
    assert roles == ["system", "human"]  # instructions, then this question: earlier questions aren't sent
    assert "First question?" not in str(prompt["messages"])
    last = prompt["messages"][-1]["content"]
    assert "CASE DETAILS:" in last and "WP(C) 123/2024" in last and "Day 1.pdf" in last
    assert last.endswith("Second question?") and prompt["is_truncated"] is False

    # Answers from before prompts were kept: none to show.
    thread_turns = services.db.collection("threads").document(f"u1__{CASE_ID}").collection("turns")
    old_id = uuid.uuid4().hex
    await thread_turns.document(old_id).set(
        {"question": "Old?", "answer": "Old.", "created_at": "2026-01-01T00:00:00Z"}
    )
    listed = {item["id"]: item for item in (await client.get(f"{BASE_PATH}/turns")).json()["items"]}
    assert listed[old_id]["has_prompt"] is False
    missing = await client.get(f"{BASE_PATH}/turns/{old_id}/prompt")
    assert missing.status_code == 404 and missing.json()["code"] == "prompt_not_saved"

    assert (await client.delete(f"{BASE_PATH}/turns/{turn_id}")).status_code == 204
    assert (await client.get(f"{BASE_PATH}/turns/{turn_id}/prompt")).status_code == 404
    prompts = services.db.collection("threads").document(f"u1__{CASE_ID}").collection("prompts")
    assert turn_id not in [snapshot.id async for snapshot in prompts.stream()]  # deleted with its answer


async def test_earlier_questions_are_sent_only_when_configured(
    client: AsyncClient, case: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    from app import config

    await wait_job(client, (await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES))["job"]["id"])
    await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(question="First question?"))
    monkeypatch.setattr(config, "CHAT_HISTORY_MAX_TURNS", 50)
    second = build_turn(question="Second question?")
    await client.post(f"{BASE_PATH}/turns/stream", json=second)
    prompt = (await client.get(f"{BASE_PATH}/turns/{uuid.UUID(second['turn_id']).hex}/prompt")).json()
    assert [message["role"] for message in prompt["messages"]] == ["system", "human", "ai", "human"]
    assert prompt["messages"][1]["content"] == "First question?"


def test_a_prompt_too_long_to_keep_is_cut_in_its_longest_message() -> None:
    from langchain_core.messages import HumanMessage, SystemMessage

    from app import config

    record = chat_module.build_prompt_record(
        [SystemMessage("Rules."), HumanMessage("x" * (config.TURN_PROMPT_MAX_CHARS + 500))]
    )
    assert record["is_truncated"] is True and record["messages"][0]["content"] == "Rules."
    assert record["messages"][1]["content"].endswith("[cut here: the rest was too long to keep]")
    assert sum(len(message["content"]) for message in record["messages"]) < config.TURN_PROMPT_MAX_CHARS + 100
