from __future__ import annotations

from typing import Any

from httpx import AsyncClient

from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload
from tests.test_turns import build_turn, parse_events

BASE = f"/api/v1/cases/{CASE_ID}/turns"


async def _ask(client: AsyncClient, **overrides: Any) -> tuple[str, dict[str, Any]]:
    response = await client.post(f"{BASE}/stream", json=build_turn(**overrides))
    turn = parse_events(response.text)[-1]["turn"]
    return turn["id"], (await client.get(f"{BASE}/{turn['id']}/passages")).json()


async def test_passages_with_similarity_only(client: AsyncClient, case: dict[str, Any]) -> None:
    await wait_job(client, (await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES))["job"]["id"])
    turn_id, passages = await _ask(client, chunk_count=4)
    assert passages["search_type"] == "similarity" and passages["rerank_model_label"] is None
    items = passages["items"]
    assert len(items) == 4  # no reranker or MMR: the search fetches only the 4 sent
    assert [item["citation_number"] for item in items] == [1, 2, 3, 4]
    assert all(item["similarity"] is not None and item["mmr_order"] is None for item in items)
    assert all(item["rerank_score"] is None for item in items)
    assert items[0]["filename"] == "Day 1.pdf" and items[0]["text"]

    turns = (await client.get(BASE)).json()["items"]
    assert turns[0]["has_passages"] is True
    await client.delete(f"{BASE}/{turn_id}")  # deleted with its answer
    assert (await client.get(f"{BASE}/{turn_id}/passages")).status_code == 404


async def test_passages_with_mmr_show_its_picks(client: AsyncClient, case: dict[str, Any]) -> None:
    await wait_job(client, (await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES))["job"]["id"])
    _, passages = await _ask(client, chunk_count=4, search_type="mmr", mmr_variety=60)
    items = passages["items"]
    assert passages["search_type"] == "mmr" and passages["mmr_variety"] == 60
    assert len(items) > 4  # MMR searched a wider pool than the 4 it sent
    picks = sorted(item["mmr_order"] for item in items if item["mmr_order"] is not None)
    assert picks == [1, 2, 3, 4]
    sent = [item for item in items if item["citation_number"] is not None]
    assert len(sent) == 4 and all(item["mmr_order"] is not None for item in sent)


async def test_passages_when_everything_was_sent(client: AsyncClient, case: dict[str, Any]) -> None:
    await wait_job(client, (await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES))["job"]["id"])
    _, passages = await _ask(client, material_mode="auto")  # small: Automatic sends it all
    assert passages["material_sent"] == "all"
    assert [(item["filename"], item["similarity"], item["citation_number"]) for item in passages["items"]] == [
        ("Day 1.pdf", None, 1)
    ]
