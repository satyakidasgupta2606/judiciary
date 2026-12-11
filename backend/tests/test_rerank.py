from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient
from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda

from app import config
from app.llm.models import ModelSpec
from app.rag import rerank as rerank_module
from app.rag.rerank import CohereReranker, LlmReranker, PassageScores, build_reranker_factory
from app.rag.retrieval import pool_size
from app.rag.vector_store import Hit
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload
from tests.test_turns import build_turn, parse_events

BASE_PATH = f"/api/v1/cases/{CASE_ID}"
HITS = [Hit("acts", f"{name}.pdf", name, f"passage {name}", 0.9 - index / 10) for index, name in enumerate("abcd")]
GEMINI_RANK = ModelSpec(
    id="gemini-2.5-flash-lite-rank",
    label="Gemini 2.5 Flash Lite",
    model="gemini-2.5-flash-lite",
    provider="google_genai",
    is_reasoning_model=True,
    model_type="rerank",
    thinking_parameter="thinking_budget",
    thinking_levels=(("Off", "0"), ("Low", "1024")),
)
COHERE_RANK = ModelSpec(
    id="cohere-rerank-3.5", label="Cohere Rerank 3.5", model="rerank-v3.5", provider="cohere", model_type="rerank"
)


# ---- units ----------------------------------------------------------------------------


@pytest.mark.parametrize(("n", "expected"), [(8, 24), (4, 20), (12, 36), (200, 300), (150, 300)])
def test_rerank_pool_size_scales_with_n_within_limits(n: int, expected: int) -> None:
    """LangChain §5.11: pool = max(N, min(MAX, max(MIN, N x MULTIPLIER)))."""
    pool = pool_size(n, config.RERANK_FETCH_MULTIPLIER, config.RERANK_FETCH_MIN_COUNT, config.RERANK_FETCH_MAX_COUNT)
    assert pool == expected


def test_pool_size_is_never_below_n() -> None:
    assert pool_size(500, 3, 20, 300) == 500


class GraderFactory:
    """A model factory whose structured output returns fixed scores per batch (or raises)."""

    def __init__(self, scores: list[list[float]] | Exception) -> None:
        self.scores = scores
        self.thinking_levels: list[str | None] = []

    def __call__(self, spec: Any, *, max_tokens: int, temperature: float, thinking_level: str | None) -> Any:
        self.thinking_levels.append(thinking_level)
        factory = self

        class Model:
            def with_structured_output(self, schema: Any, include_raw: bool) -> Any:
                batches = iter(factory.scores) if isinstance(factory.scores, list) else None

                def grade(_: Any) -> dict[str, Any]:
                    if batches is None:
                        raise factory.scores  # type: ignore[misc]
                    raw = AIMessage(
                        content="", usage_metadata={"input_tokens": 50, "output_tokens": 5, "total_tokens": 55}
                    )
                    return {"parsed": PassageScores(scores=next(batches)), "raw": raw}

                return RunnableLambda(grade)

        return Model()


async def test_llm_reranker_with_scores_returns_best_first_with_usage_and_no_thinking() -> None:
    factory = GraderFactory([[0.1, 0.9, 0.5, 0.7]])
    result = await LlmReranker(GEMINI_RANK, factory).rerank("question", HITS, 3)
    assert [hit.document_id for hit in result.hits] == ["b", "d", "c"]
    assert [hit.score for hit in result.hits] == [0.9, 0.7, 0.5]
    assert result.warning is None and result.usage is not None and result.usage.input_tokens == 50
    assert factory.thinking_levels == ["Off"]


async def test_llm_reranker_in_batches_keeps_passage_order_across_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "RERANK_LLM_BATCH_SIZE", 2)
    result = await LlmReranker(GEMINI_RANK, GraderFactory([[0.2, 0.1], [0.4, 0.3]])).rerank("question", HITS, 4)
    assert [hit.document_id for hit in result.hits] == ["c", "d", "a", "b"]
    assert result.usage is not None and result.usage.input_tokens == 100


@pytest.mark.parametrize("scores", [[[0.5, 0.4]], RuntimeError("provider down")])
async def test_llm_reranker_with_bad_or_failed_grading_keeps_search_order(scores: Any) -> None:
    result = await LlmReranker(GEMINI_RANK, GraderFactory(scores)).rerank("question", HITS, 2)
    assert [hit.document_id for hit in result.hits] == ["a", "b"]
    assert result.warning and "kept in search order" in result.warning


async def test_cohere_reranker_with_scores_returns_cohere_order(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "COHERE_API_KEY", "test")
    seen: dict[str, Any] = {}

    class FakeCohereRerank:
        def __init__(self, **kwargs: Any) -> None:
            seen.update(kwargs)

        async def acompress_documents(self, documents: list[Any], query: str) -> list[Any]:
            picked = [documents[2], documents[0]]
            return [
                doc.model_copy(update={"metadata": {**doc.metadata, "relevance_score": score}})
                for doc, score in zip(picked, [0.8, 0.3], strict=True)
            ]

    monkeypatch.setattr(rerank_module, "CohereRerank", FakeCohereRerank)
    result = await CohereReranker(COHERE_RANK).rerank("question", HITS, 2)
    assert [(hit.document_id, hit.score) for hit in result.hits] == [("c", 0.8), ("a", 0.3)]
    assert seen["model"] == "rerank-v3.5" and seen["top_n"] == 2
    assert result.search_count == 1 and result.usage is None
    many = [Hit("acts", "x.pdf", str(index), f"passage {index}", 0.5) for index in range(250)]
    assert (await CohereReranker(COHERE_RANK).rerank("question", many, 2)).search_count == 3  # 100 per search


async def test_cohere_reranker_when_cohere_fails_keeps_search_order(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "COHERE_API_KEY", "test")

    class BrokenCohereRerank:
        def __init__(self, **kwargs: Any) -> None: ...

        async def acompress_documents(self, documents: list[Any], query: str) -> list[Any]:
            raise TimeoutError("slow")

    monkeypatch.setattr(rerank_module, "CohereRerank", BrokenCohereRerank)
    result = await CohereReranker(COHERE_RANK).rerank("question", HITS, 2)
    assert [hit.document_id for hit in result.hits] == ["a", "b"] and result.warning


# ---- API -------------------------------------------------------------------------------


async def test_meta_lists_rank_models_with_missing_key_setting(client: AsyncClient) -> None:
    meta = (await client.get("/api/v1/meta")).json()
    ranks = {model["id"]: model for model in meta["rerank_models"]}
    assert ranks["cohere-rerank-3.5"]["is_available"] is False
    assert ranks["cohere-rerank-3.5"]["missing_setting"] == "COHERE_API_KEY"
    assert ranks["gemini-2.5-flash-lite-rank"]["is_available"] is True
    assert "cohere-rerank-3.5" not in [model["id"] for model in meta["models"]]
    assert meta["chunk_count"] == {"min": 4, "max": 200, "default": 8}
    assert meta["max_output_tokens"] == {"min": 1000, "max": 20000, "default": 2048}


async def test_stream_turn_with_rank_model_reranks_and_meters_it(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    response = await client.post(
        f"{BASE_PATH}/turns/stream",
        json=build_turn(chunk_count=4, rerank_model_id="gemini-2.5-flash-lite-rank", max_output_tokens=3000),
    )
    events = parse_events(response.text)
    sources_event = next(event for event in events if event["type"] == "sources")
    reranker = services.reranker_factory.rerankers[-1]
    _, candidates, top_n = reranker.calls[-1]
    assert top_n == 4 and candidates >= len(sources_event["sources"])
    assert sources_event["sources"][0]["score"] == 1.0 and sources_event["warnings"] == []
    assert services.model_factory.calls[-1] == ("gemini-2.5-flash-lite", 3000, 0.2)
    kinds = [call["kind"] for call in (await client.get("/api/v1/me/usage")).json()["recent_calls"]]
    assert sorted(kinds) == ["chat", "document_embedding", "query_embedding", "rerank"]
    used = events[-1]["turn"]["retrieval"]  # similarity + reranker: pool max(20, 4 x 3) = 20
    assert (used["search_type"], used["searched_count"], used["rerank_pool_count"]) == ("similarity", 20, 20)
    assert used["rerank_model_id"] == "gemini-2.5-flash-lite-rank" and used["mmr_variety"] is None

    # Passages: every one found, in search order; the 4 sent carry their rank score and [n].
    turn_id = events[-1]["turn"]["id"]
    passages = (await client.get(f"{BASE_PATH}/turns/{turn_id}/passages")).json()
    items = passages["items"]
    assert passages["rerank_model_label"] and len(items) > 4
    assert [item["position"] for item in items] == list(range(1, len(items) + 1))
    similarities = [item["similarity"] for item in items]
    assert None not in similarities and similarities == sorted(similarities, reverse=True)
    sent = [item for item in items if item["citation_number"] is not None]
    assert sorted(item["citation_number"] for item in sent) == [1, 2, 3, 4]
    assert all(item["rerank_score"] is not None for item in sent)


async def test_stream_turn_when_reranker_fails_warns_and_answers(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    services.reranker_factory.should_fail = True
    response = await client.post(
        f"{BASE_PATH}/turns/stream", json=build_turn(rerank_model_id="gemini-2.5-flash-lite-rank")
    )
    events = parse_events(response.text)
    sources_event = next(event for event in events if event["type"] == "sources")
    assert "kept in search order" in sources_event["warnings"][0] and events[-1]["type"] == "done"


@pytest.mark.parametrize(
    ("rerank_model_id", "status", "code"),
    [
        ("gpt-4.1", 422, "not_a_rank_model"),
        ("nope", 422, "unknown_model"),
        ("cohere-rerank-3.5", 503, "model_not_configured"),
    ],
)
async def test_stream_turn_with_bad_rank_model_fails_before_streaming(
    client: AsyncClient, case: dict[str, Any], services: Any, rerank_model_id: str, status: int, code: str
) -> None:
    services.reranker_factory = build_reranker_factory(services.model_factory)  # real factory: checks keys
    response = await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(rerank_model_id=rerank_model_id))
    assert response.status_code == status and response.json()["code"] == code


async def test_stream_turn_with_max_tokens_over_model_limit_is_capped(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    models = {model["id"]: model for model in (await client.get("/api/v1/models")).json()}
    gpt = models["gpt-4.1"]
    pricing = [{**rate, "output_token_limit": 1500} for rate in gpt["pricing"]]
    body = {key: gpt[key] for key in ("label", "model_type", "is_reasoning_model", "provider_model_id", "is_enabled")}
    assert (await client.put("/api/v1/models/gpt-4.1", json={**body, "pricing": pricing})).status_code == 200
    await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(model_id="gpt-4.1", max_output_tokens=4000))
    assert services.model_factory.calls[-1] == ("gpt-4.1", 1500, 0.2)


SEARCH_PRICE = {"price_usd": 2.0, "search_count": 1000, "effective_date": "2025-01-01"}


@pytest.mark.parametrize(
    ("provider_model_id", "model_type", "is_reasoning_model", "billing", "code"),
    [
        ("cohere:rerank-v3.5", "chat", False, "per_token", "rank_only_provider"),
        ("cohere:rerank-v3.5", "rerank", True, "per_search", "not_a_reasoning_model"),
        ("cohere:rerank-v3.5", "rerank", False, "per_token", "billing_mismatch"),
        ("google_genai:gemini-2.5-flash", "rerank", False, "per_search", "billing_mismatch"),
        ("openai:gpt-4.1", "chat", False, "per_search", "validation_error"),
    ],
)
async def test_create_rank_model_with_bad_combination_returns_422(
    client: AsyncClient, provider_model_id: str, model_type: str, is_reasoning_model: bool, billing: str, code: str
) -> None:
    body = {
        "provider_model_id": provider_model_id,
        "label": "Cohere",
        "model_type": model_type,
        "is_reasoning_model": is_reasoning_model,
        "billing": billing,
        "pricing": [_price()],
        "search_pricing": [SEARCH_PRICE],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 422 and response.json()["code"] == code


async def test_create_rank_model_with_chat_models_id_gets_its_own_id(client: AsyncClient) -> None:
    body = {
        "provider_model_id": "openai:gpt-4.1",
        "label": "GPT-4.1 grader",
        "model_type": "rerank",
        "is_reasoning_model": False,
        "pricing": [_price()],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 201 and response.json()["id"] == "gpt-4-1-rank"
    duplicate = await client.post("/api/v1/models", json=body)
    assert duplicate.status_code == 409 and duplicate.json()["code"] == "model_exists"


def _price() -> dict[str, Any]:
    return {
        "input_usd_per_million_tokens": 1,
        "input_token_limit": 1000,
        "output_usd_per_million_tokens": 1,
        "output_token_limit": 1000,
        "effective_date": "2025-01-01",
    }


async def test_list_models_seeds_cohere_with_per_search_pricing(client: AsyncClient) -> None:
    models = {model["id"]: model for model in (await client.get("/api/v1/models")).json()}
    cohere = models["cohere-rerank-3.5"]
    assert cohere["billing"] == "per_search" and cohere["pricing"] == [] and cohere["current_rate"] is None
    assert cohere["current_search_rate"] == {"price_usd": 2.0, "search_count": 1000, "effective_date": "2025-01-01"}
    assert models["gemini-2.5-flash-lite-rank"]["billing"] == "per_token"


async def test_create_cohere_model_per_search_saves_only_search_pricing(client: AsyncClient) -> None:
    body = {
        "provider_model_id": "cohere:rerank-v4.0-fast",
        "label": "Cohere Rerank 4 Fast",
        "model_type": "rerank",
        "is_reasoning_model": False,
        "billing": "per_search",
        "pricing": [_price()],  # ignored: not this model's billing
        "search_pricing": [SEARCH_PRICE],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 201
    saved = response.json()
    assert saved["pricing"] == [] and saved["search_pricing"][0]["search_count"] == 1000


async def test_create_per_search_model_without_search_lines_returns_422(client: AsyncClient) -> None:
    body = {
        "provider_model_id": "cohere:rerank-v4.0-fast",
        "label": "Cohere Rerank 4 Fast",
        "model_type": "rerank",
        "is_reasoning_model": False,
        "billing": "per_search",
        "pricing": [_price()],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == 422 and response.json()["code"] == "validation_error"


async def test_stream_turn_with_per_search_ranker_meters_searches(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    await client.post(f"{BASE_PATH}/turns/stream", json=build_turn(rerank_model_id="cohere-rerank-3.5"))
    usage = (await client.get("/api/v1/me/usage")).json()
    rerank_call = next(call for call in usage["recent_calls"] if call["kind"] == "rerank")
    assert rerank_call["search_count"] == 1 and rerank_call["total_tokens"] == 0
    assert usage["search_count"] == 1


def test_cohere_counts_long_passages_as_several_documents() -> None:
    from app.rag.rerank import count_cohere_searches

    question = "Does the SIR notification violate Article 14?"  # ~11 tokens
    short = ["x" * 1000] * 100  # ~250 tokens each: one document each -> 100 documents, 1 search
    assert count_cohere_searches(question, short) == 1
    long = ["x" * 6000] * 30  # ~1,500 tokens each: 4 documents each -> 120 documents, 2 searches
    assert count_cohere_searches(question, long) == 2
    assert count_cohere_searches(question, ["x" * 1000] * 101) == 2  # past 100 documents
