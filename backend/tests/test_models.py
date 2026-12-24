from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.llm.models import ModelSpec, build_provider_kwargs, choose_background_level
from app.repositories.list_cache import drop_cached
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import upload

PRICE = {
    "input_usd_per_million_tokens": 0.25,
    "input_token_limit": 400_000,
    "output_usd_per_million_tokens": 2.0,
    "output_token_limit": 128_000,
    "effective_date": "2025-08-07",
}
NEW_MODEL = {
    "model_type": "chat",
    "is_reasoning_model": True,
    "provider_model_id": "openai:gpt-5-mini",
    "label": "GPT-5 mini",
    "pricing": [PRICE],
}
GPT_41 = {
    "model_type": "chat",
    "is_reasoning_model": False,
    "provider_model_id": "openai:gpt-4.1",
    "label": "GPT-4.1",
    "pricing": [PRICE],
}


async def test_list_models_when_empty_seeds_the_defaults(client: AsyncClient) -> None:
    models = [model for model in (await client.get("/api/v1/models")).json() if model["model_type"] == "chat"]
    assert [model["id"] for model in models] == ["gemini-2.5-flash-lite", "gpt-4.1", "qwen3-32b"]
    gemini = models[0]
    assert gemini["provider_model_id"] == "google_genai:gemini-2.5-flash-lite" and gemini["is_reasoning_model"]
    assert gemini["current_rate"]["input_usd_per_million_tokens"] == 0.10
    assert models[2]["provider_model_id"] == "groq:qwen/qwen3-32b"
    meta = (await client.get("/api/v1/meta")).json()
    assert [model["id"] for model in meta["models"]] == ["gemini-2.5-flash-lite", "gpt-4.1", "qwen3-32b"]
    assert meta["default_model_id"] == "gemini-2.5-flash-lite"


async def test_create_and_update_model_as_admin_changes_the_picker(client: AsyncClient) -> None:
    future = {**PRICE, "effective_date": "2099-01-01", "input_usd_per_million_tokens": 0.5}
    response = await client.post("/api/v1/models", json={**NEW_MODEL, "pricing": [future, PRICE]})
    assert response.status_code == 201
    created = response.json()
    assert created["id"] == "gpt-5-mini" and created["provider"] == "openai" and created["is_available"] is True
    # Sorted oldest first; the current rate is the latest one that has arrived, not the announced one.
    assert [rate["effective_date"] for rate in created["pricing"]] == ["2025-08-07", "2099-01-01"]
    assert created["current_rate"]["input_usd_per_million_tokens"] == 0.25
    response = await client.post("/api/v1/models", json=NEW_MODEL)
    assert response.status_code == 409 and response.json()["code"] == "model_exists"

    # Switching a model off removes it from everyone's picker and refuses it.
    response = await client.put("/api/v1/models/gpt-4.1", json={**GPT_41, "is_enabled": False})
    assert response.status_code == 200 and response.json()["is_enabled"] is False
    meta = (await client.get("/api/v1/meta")).json()
    assert [model["id"] for model in meta["models"]] == ["gemini-2.5-flash-lite", "gpt-5-mini", "qwen3-32b"]
    response = await client.put("/api/v1/models/missing", json=NEW_MODEL)
    assert response.status_code == 404


async def test_create_model_with_invalid_schedule_or_provider_returns_422(client: AsyncClient) -> None:
    only_future = {**NEW_MODEL, "pricing": [{**PRICE, "effective_date": "2099-01-01"}]}
    response = await client.post("/api/v1/models", json=only_future)
    assert response.status_code == 422 and response.json()["code"] == "no_current_price"
    response = await client.post("/api/v1/models", json={**NEW_MODEL, "pricing": [PRICE, PRICE]})
    assert response.status_code == 422
    response = await client.post("/api/v1/models", json={**NEW_MODEL, "provider_model_id": "anthropic:claude-x"})
    assert response.status_code == 422 and response.json()["code"] == "unsupported_provider"
    response = await client.post("/api/v1/models", json={**NEW_MODEL, "provider_model_id": "gpt-5-mini"})
    assert response.status_code == 422  # no provider prefix
    response = await client.post("/api/v1/models", json={**NEW_MODEL, "pricing": []})
    assert response.status_code == 422


async def test_embedding_model_is_kept_out_of_the_picker(client: AsyncClient) -> None:
    body = {
        **NEW_MODEL,
        "model_type": "embed",
        "is_reasoning_model": False,
        "provider_model_id": "google_genai:gemini-embedding-001",
        "label": "Gemini Embedding",
        "is_enabled": False,  # the seeded Gemini Embedding 2 is the enabled Embed model
    }
    assert (await client.post("/api/v1/models", json=body)).status_code == 201
    meta = (await client.get("/api/v1/meta")).json()
    assert "gemini-embedding-001" not in [model["id"] for model in meta["models"]]


async def test_create_model_when_not_admin_returns_403(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "AUTH_ADMIN_EMAILS", ["chief@court.in"])
    response = await client.post("/api/v1/models", json=NEW_MODEL)
    assert response.status_code == 403 and response.json()["code"] == "admin_required"
    assert (await client.get("/api/v1/me")).json()["is_admin"] is False


async def test_stream_turn_with_disabled_model_returns_422(client: AsyncClient, case: dict[str, Any]) -> None:
    await client.get("/api/v1/models")  # seed
    body = {**NEW_MODEL, "label": "Qwen3 32B (Groq)", "provider_model_id": "groq:qwen/qwen3-32b", "is_enabled": False}
    assert (await client.put("/api/v1/models/qwen3-32b", json=body)).status_code == 200
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/turns/stream",
        json={"turn_id": "0" * 32, "question": "Summarise", "model_id": "qwen3-32b", "categories": ["acts"]},
    )
    assert response.status_code == 422 and response.json()["code"] == "model_disabled"


GEMINI_LEVELS = {
    "parameter": "thinking_level",
    "levels": [
        {"name": "Low", "value": "low"},
        {"name": "Medium", "value": "medium"},
        {"name": "High", "value": "high"},
    ],
}


async def test_update_thinking_levels_as_admin_sets_the_dropdown_and_the_parameter(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    models = {model["id"]: model for model in (await client.get("/api/v1/models")).json()}
    # Seeded: Gemini 2.5 thinking budgets, sent as numbers.
    assert models["gemini-2.5-flash-lite"]["thinking"]["parameter"] == "thinking_budget"
    assert [level["name"] for level in models["gemini-2.5-flash-lite"]["thinking"]["levels"]] == [
        "Off",
        "Low",
        "Medium",
        "High",
    ]
    response = await client.put("/api/v1/models/gemini-2.5-flash-lite/thinking-levels", json=GEMINI_LEVELS)
    assert response.status_code == 200
    assert response.json()["thinking"]["updated_by"] == "judge@court.in"
    meta = {model["id"]: model for model in (await client.get("/api/v1/meta")).json()["models"]}
    assert meta["gemini-2.5-flash-lite"]["thinking_levels"] == ["Low", "Medium", "High"]
    assert meta["gpt-4.1"]["thinking_levels"] == []  # not a reasoning model

    # The level a user picks reaches the model as its value; no level sends nothing.
    turn = {"question": "Summarise", "model_id": "gemini-2.5-flash-lite", "categories": ["acts"]}
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/turns/stream", json={**turn, "turn_id": "1" * 32, "thinking_level": "High"}
    )
    assert response.status_code == 200 and services.model_factory.thinking_levels[-1] == "High"
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/turns/stream", json={**turn, "turn_id": "2" * 32, "thinking_level": "Extreme"}
    )
    assert response.status_code == 422 and response.json()["code"] == "unknown_thinking_level"


async def test_update_thinking_levels_with_bad_input_returns_422(client: AsyncClient) -> None:
    await client.get("/api/v1/models")  # seed
    url = "/api/v1/models/{}/thinking-levels"
    response = await client.put(url.format("gpt-4.1"), json=GEMINI_LEVELS)
    assert response.status_code == 422 and response.json()["code"] == "not_a_reasoning_model"
    response = await client.put(url.format("qwen3-32b"), json={**GEMINI_LEVELS, "parameter": "temperature"})
    assert response.status_code == 422 and response.json()["code"] == "reserved_parameter"
    duplicate = {"parameter": "x", "levels": [{"name": "Low", "value": "1"}, {"name": "low", "value": "2"}]}
    assert (await client.put(url.format("qwen3-32b"), json=duplicate)).status_code == 422
    assert (await client.put(url.format("qwen3-32b"), json={"levels": GEMINI_LEVELS["levels"]})).status_code == 422
    # Remove all: the model then gets no thinking setting.
    response = await client.put(url.format("qwen3-32b"), json={"parameter": None, "levels": []})
    assert response.status_code == 200 and response.json()["thinking"] == {
        "parameter": None,
        "levels": [],
        "updated_by": "judge@court.in",
        "updated_at": response.json()["thinking"]["updated_at"],
    }


async def test_update_model_keeps_its_thinking_levels(client: AsyncClient) -> None:
    await client.get("/api/v1/models")
    body = {**NEW_MODEL, "label": "Gemini Lite", "provider_model_id": "google_genai:gemini-2.5-flash-lite"}
    response = await client.put("/api/v1/models/gemini-2.5-flash-lite", json=body)
    assert response.status_code == 200 and len(response.json()["thinking"]["levels"]) == 4


def _spec(**overrides: Any) -> ModelSpec:
    base: dict[str, Any] = {
        "id": "g",
        "label": "G",
        "model": "gemini-3.7-flash",
        "provider": "google_genai",
        "is_reasoning_model": True,
        "thinking_parameter": "thinking_budget",
        "thinking_levels": (("Off", "0"), ("Low", "1024"), ("Dynamic", "-1")),
    }
    return ModelSpec(**{**base, **overrides})


@pytest.mark.parametrize(
    ("spec", "level", "expected"),
    [
        (_spec(), "Low", {"thinking_budget": 1024}),  # digits: sent as a number
        (_spec(), "dynamic", {"thinking_budget": -1}),  # names match in any case
        (
            _spec(thinking_parameter="thinking_level", thinking_levels=(("High", "high"),)),
            "High",
            {"thinking_level": "high"},
        ),
        (_spec(), None, {}),  # no level chosen: the model's own default
        (_spec(is_reasoning_model=False), "Low", {}),
        (
            _spec(provider="openai", thinking_parameter="reasoning_effort", thinking_levels=(("Low", "low"),)),
            "Low",
            {"stream_usage": True, "reasoning_effort": "low"},
        ),
        (
            _spec(provider="groq", thinking_parameter="reasoning_effort", thinking_levels=(("Off", "none"),)),
            "Off",
            {"reasoning_format": "hidden", "reasoning_effort": "none"},
        ),
    ],
)
def test_build_provider_kwargs_with_thinking_level_sends_its_value(
    spec: ModelSpec, level: str | None, expected: dict[str, Any]
) -> None:
    assert build_provider_kwargs(spec, level) == expected


def test_choose_background_level_uses_the_configured_name_or_the_first_level() -> None:
    assert choose_background_level(_spec(), "Low") == "Low"
    assert choose_background_level(_spec(), "Medium") == "Off"  # no Medium: the first level
    assert choose_background_level(_spec(thinking_levels=()), "Low") is None


async def test_analysis_uses_the_chosen_level_and_the_background_level_for_notes(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "judgement", "Judgement.pdf", ["The petition is dismissed. No order as to costs."])
    await wait_job(client, accepted["job"]["id"])
    response = await client.post(
        f"/api/v1/cases/{CASE_ID}/analyses",
        json={"judgement_filename": "Judgement.pdf", "model_id": "gemini-2.5-flash-lite", "thinking_level": "High"},
    )
    assert response.status_code == 202, response.json()
    await wait_job(client, response.json()["id"])
    assert services.model_factory.thinking_levels[-2:] == ["Low", "High"]  # BACKGROUND_THINKING_LEVEL, then the user's


async def test_list_models_with_first_version_records_upgrades_them(client: AsyncClient, services: Any) -> None:
    # Records written by the first registry version (no provider_model_id, no pricing).
    services.db.docs["models/gpt-4.1"] = {
        "label": "GPT-4.1",
        "provider": "openai",
        "model": "gpt-4.1",
        "supports_thinking": False,
        "is_enabled": True,
    }
    services.db.docs["models/gpt-5-mini"] = {
        "label": "GPT-5 mini",
        "provider": "openai",
        "model": "gpt-5-mini",
        "supports_thinking": True,
        "is_enabled": True,
    }
    models = {model["id"]: model for model in (await client.get("/api/v1/models")).json()}
    assert models["gpt-4.1"]["provider_model_id"] == "openai:gpt-4.1"
    assert models["gpt-4.1"]["current_rate"]["output_usd_per_million_tokens"] == 8.0  # seeded model: default price
    assert models["gpt-5-mini"]["is_reasoning_model"] is True and models["gpt-5-mini"]["pricing"] == []
    stored = services.db.docs["models/gpt-5-mini"]
    assert stored["provider_model_id"] == "openai:gpt-5-mini" and "supports_thinking" not in stored
    # The upgraded models still work in the picker.
    meta = (await client.get("/api/v1/meta")).json()
    assert [model["id"] for model in meta["models"]] == ["gpt-4.1", "gpt-5-mini"]


async def test_delete_model_as_admin_removes_it_but_keeps_the_last_chat_model(client: AsyncClient) -> None:
    await client.get("/api/v1/models")  # seed
    for model_id in ("gpt-4.1", "qwen3-32b"):
        assert (await client.delete(f"/api/v1/models/{model_id}")).status_code == 204
    models = (await client.get("/api/v1/models")).json()
    assert [model["id"] for model in models if model["model_type"] == "chat"] == ["gemini-2.5-flash-lite"]
    response = await client.delete("/api/v1/models/gemini-2.5-flash-lite")
    assert response.status_code == 409 and response.json()["code"] == "last_chat_model"
    assert (await client.delete("/api/v1/models/missing")).status_code == 404


async def test_list_models_with_old_embedding_type_saves_it_as_embed(client: AsyncClient, services: Any) -> None:
    await client.get("/api/v1/models")  # seed
    old = {
        "label": "Gemini Embedding",
        "model_type": "embedding",
        "is_reasoning_model": False,
        "provider_model_id": "google_genai:gemini-embedding-001",
        "is_enabled": True,
        "billing": "per_token",
        "pricing": [],
        "search_pricing": [],
        "thinking": {"parameter": None, "levels": []},
    }
    await services.db.collection("models").document("gemini-embedding-001").set(old)
    drop_cached(services.db, "models")  # written straight to the database, as by an old version
    models = {model["id"]: model for model in (await client.get("/api/v1/models")).json()}
    assert models["gemini-embedding-001"]["model_type"] == "embed"
    stored = (await services.db.collection("models").document("gemini-embedding-001").get()).to_dict()
    assert stored["model_type"] == "embed"


@pytest.mark.parametrize(("model_type", "status"), [("embed", 201), ("chat", 422)])
async def test_create_model_with_zero_output_limit_allowed_only_for_embed(
    client: AsyncClient, model_type: str, status: int
) -> None:
    body = {
        "provider_model_id": "google_genai:gemini-embedding-002",
        "label": "Gemini Embedding 2",
        "model_type": model_type,
        "is_enabled": False,  # only one Embed model may be enabled
        "is_reasoning_model": False,
        "pricing": [
            {
                "input_usd_per_million_tokens": 0.15,
                "input_token_limit": 2048,
                "output_usd_per_million_tokens": 0,
                "output_token_limit": 0,
                "effective_date": "2025-01-01",
            }
        ],
    }
    response = await client.post("/api/v1/models", json=body)
    assert response.status_code == status
    if status == 201:
        assert response.json()["current_rate"]["output_token_limit"] == 0
    else:
        assert response.json()["code"] == "validation_error"
