"""Ask AI -> "Send whole documents, no search": one folder's cleaned documents (or saved
summaries) go to the model in groups, and the answer is revised after each group."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from langchain_core.messages import AIMessage, BaseMessage
from langchain_core.runnables import RunnableLambda

from app import config
from app.services.group_answer import GroupDocument, build_groups
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import upload
from tests.test_turns import build_turn, parse_events

BASE = f"/api/v1/cases/{CASE_ID}/turns"
LINES = [f"Paragraph {n}: the Commission revised the electoral rolls of the constituency." for n in range(12)]


class RecordingModels:
    """Each call answers "Answer after call n." and keeps the messages it was sent."""

    def __init__(self) -> None:
        self.prompts: list[list[BaseMessage]] = []
        self.max_tokens: list[int] = []

    def __call__(self, spec: Any, *, max_tokens: int, **_: Any) -> Any:
        self.max_tokens.append(max_tokens)

        def reply(prompt: Any) -> AIMessage:
            self.prompts.append(prompt.to_messages())
            return AIMessage(
                content=f"Answer after call {len(self.prompts)}.",
                usage_metadata={
                    "input_tokens": 1000,
                    "output_tokens": 50,
                    "total_tokens": 1050,
                    "input_token_details": {"cache_read": 600 if len(self.prompts) > 3 else 0},
                },
            )

        return RunnableLambda(reply)


def test_documents_are_packed_into_groups_in_order() -> None:
    documents = [GroupDocument(n, "acts", f"{n}.pdf", "x" * size) for n, size in enumerate([400, 400, 1500], 1)]
    groups = build_groups(documents, 1000)
    assert [group.count("Source: acts") for group in groups] == [2, 1, 1]  # the long one is cut in two
    assert "[3] Source: acts — 3.pdf (part 1 of 2)" in groups[1] and "(part 2 of 2)" in groups[2]


async def test_whole_documents_are_read_group_by_group_and_the_answer_revised(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    for name in ("Act one.pdf", "Act two.pdf", "Act three.pdf"):
        await wait_job(client, (await upload(client, "acts", name, LINES))["job"]["id"])
    await upload(client, "acts", "Not cleaned.pdf", LINES, should_embed=False)
    monkeypatch.setattr(config, "DOCUMENTS_GROUP_CHARS", 1_200)  # one document a group
    models = RecordingModels()
    monkeypatch.setattr(services, "model_factory", models)

    turn = build_turn(material_mode="documents", categories=["acts"], document_source="cleaned", model_id="gpt-4.1")
    events = parse_events((await client.post(f"{BASE}/stream", json=turn)).text)
    reading = [(event["group"], event["group_count"]) for event in events if event.get("stage") == "reading"]
    assert reading == [(1, 3), (2, 3), (3, 3)]
    sources = next(event for event in events if event["type"] == "sources")
    assert [source["filename"] for source in sources["sources"]] == ["Act one.pdf", "Act three.pdf", "Act two.pdf"]
    assert sources["warnings"] == ["1 document(s) aren't cleaned yet, so they weren't sent: Not cleaned.pdf."]
    assert "".join(event["text"] for event in events if event["type"] == "token") == "Answer after call 3."
    done = events[-1]["turn"]
    assert done["answer"] == "Answer after call 3."
    used = done["retrieval"]
    assert (used["material_sent"], used["document_source"], used["document_count"], used["group_count"]) == (
        "documents",
        "cleaned",
        3,
        3,
    )
    assert (used["input_tokens"], used["cached_tokens"], used["chunk_count"]) == (3000, 0, None)
    assert models.max_tokens == [32_768]  # no Max Token: the model's whole output limit

    first, second, last = models.prompts
    # The same instructions every time; each group's documents before the question (cacheable).
    assert first[0].content == second[0].content == last[0].content
    assert "GROUP 1 OF 3" in first[1].content and "[1] Source: acts — Act one.pdf" in first[1].content
    assert "More groups follow" in first[-1].content and "answer_so_far" not in first[-1].content
    assert "<answer_so_far>\nAnswer after call 1.\n</answer_so_far>" in second[-1].content
    assert "<answer_so_far>\nAnswer after call 2.\n</answer_so_far>" in last[-1].content
    assert "This is the last group" in last[-1].content

    # Asked again: the provider read the repeated documents from its cache, and it's recorded.
    events = parse_events((await client.post(f"{BASE}/stream", json={**turn, "turn_id": str(uuid.uuid4())})).text)
    assert events[-1]["turn"]["retrieval"]["cached_tokens"] == 1800


async def test_whole_documents_need_one_folder_and_something_to_send(client: AsyncClient, case: dict[str, Any]) -> None:
    await wait_job(client, (await upload(client, "acts", "Act one.pdf", LINES))["job"]["id"])
    two = build_turn(material_mode="documents", categories=["acts", "orders"])
    refused = await client.post(f"{BASE}/stream", json=two)
    assert refused.status_code == 422 and refused.json()["code"] == "one_folder_only"
    summaries = build_turn(material_mode="documents", categories=["acts"], document_source="summaries")
    refused = await client.post(f"{BASE}/stream", json=summaries)
    assert refused.status_code == 422 and refused.json()["code"] == "no_documents"
    assert "Act one.pdf" in refused.json()["message"]
    bad = build_turn(material_mode="documents", categories=["acts"], document_source="everything")
    assert (await client.post(f"{BASE}/stream", json=bad)).status_code == 422
