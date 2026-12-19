"""Model registry: the picker list for everyone, add and update for admins."""

from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from typing import Any

from app import config
from app.core.errors import AppError
from app.domain.paths import build_slug
from app.infra.container import Services
from app.llm.models import ModelSpec, find_thinking_value, get_missing_key_setting, parse_provider_model_id
from app.repositories.base import get_utc_now
from app.repositories.models import ModelRepository, to_spec
from app.schemas.meta import ModelRead
from app.schemas.models import (
    ModelCreate,
    ModelDetailRead,
    ModelUpdate,
    PriceRateRead,
    SearchPriceRateRead,
    ThinkingLevelItem,
    ThinkingLevelsRead,
    ThinkingLevelsUpdate,
)


def is_provider_configured(provider: str) -> bool:
    return get_missing_key_setting(provider) is None


def get_latest_today() -> date:
    """Today in the timezone furthest ahead (UTC+14), so 'today' is never refused anywhere."""
    return (datetime.now(UTC) + timedelta(hours=14)).date()


def get_current_rate(pricing: list[dict[str, Any]], today: date) -> dict[str, Any] | None:
    """The latest line whose effective date has arrived."""
    arrived = [rate for rate in pricing if date.fromisoformat(rate["effective_date"]) <= today]
    return max(arrived, key=lambda rate: rate["effective_date"]) if arrived else None


def _to_option(spec: ModelSpec) -> ModelRead:
    missing = get_missing_key_setting(spec.provider)
    return ModelRead(
        id=spec.id,
        label=spec.label,
        provider=spec.provider,
        is_available=missing is None,
        missing_setting=missing,
        thinking_levels=[name for name, _ in spec.thinking_levels]
        if spec.is_reasoning_model and spec.model_type == "chat"
        else [],
    )


class ModelService:
    def __init__(self, services: Services) -> None:
        self.services = services
        self.repo = ModelRepository(services.db)

    async def list_options(self) -> tuple[list[ModelRead], str]:
        """Enabled chat models for the picker, and the default model id."""
        enabled = [spec for spec in await self.repo.list_specs() if spec.is_enabled and spec.model_type == "chat"]
        options = [_to_option(spec) for spec in enabled]
        ids = [spec.id for spec in enabled]
        default_id = config.DEFAULT_MODEL_ID if config.DEFAULT_MODEL_ID in ids else (ids[0] if ids else "")
        return options, default_id

    async def list_rerank_options(self) -> list[ModelRead]:
        """Enabled Rank models, for Retrieval settings -> Rank passages with."""
        specs = await self.repo.list_specs()
        return [_to_option(spec) for spec in specs if spec.is_enabled and spec.model_type == "rerank"]

    async def list_read_pages_options(self) -> list[ModelRead]:
        """Enabled Read Pages models, for Chunking settings -> Read pages with."""
        specs = await self.repo.list_specs()
        return [_to_option(spec) for spec in specs if spec.is_enabled and spec.model_type == "read_pages"]

    async def get_read_pages_spec(self, model_id: str | None) -> ModelSpec | None:
        """The Read Pages model an upload or Embed chose: "none" (READ_PAGES_NONE) none, None the
        first enabled one (older clients), else that model (422 if it isn't an enabled Read Pages model)."""
        if model_id == config.READ_PAGES_NONE:
            return None
        if model_id is None:
            return await self.repo.get_single_enabled_spec("read_pages")
        return await self.repo.get_enabled_spec(model_id, model_type="read_pages")

    async def get_rerank_spec(self, model_id: str) -> ModelSpec:
        """The Rank model a request chose; 422 if it is not one."""
        return await self.repo.get_enabled_spec(model_id, model_type="rerank")

    async def get_max_output_tokens(self, spec: ModelSpec, requested: int) -> int:
        """The requested answer length, capped by the model's output limit (its current pricing line)."""
        record = await self.repo.get_record(spec.id) or {}
        current = get_current_rate(record.get("pricing") or [], get_latest_today())
        limit = int(current["output_token_limit"]) if current and current.get("output_token_limit") else requested
        return min(requested, limit)

    async def get_output_token_limit(self, spec: ModelSpec) -> int | None:
        """The model's Output Token Limit (its current pricing line), or None if none is recorded."""
        record = await self.repo.get_record(spec.id) or {}
        current = get_current_rate(record.get("pricing") or [], get_latest_today())
        return int(current["output_token_limit"]) if current and current.get("output_token_limit") else None

    async def get_enabled_spec(self, model_id: str) -> ModelSpec:
        return await self.repo.get_enabled_spec(model_id)

    async def get_spec_with_level(self, model_id: str, thinking_level: str | None) -> ModelSpec:
        """The chat model for a request, checking the chosen thinking level is one of its own."""
        spec = await self.repo.get_enabled_spec(model_id)
        if thinking_level and (not spec.is_reasoning_model or find_thinking_value(spec, thinking_level) is None):
            names = ", ".join(name for name, _ in spec.thinking_levels) or "none"
            raise AppError(
                422,
                "unknown_thinking_level",
                f"'{spec.label}' has no thinking level '{thinking_level}' (its levels: {names}).",
            )
        return spec

    async def update_thinking_levels(
        self, model_id: str, body: ThinkingLevelsUpdate, updated_by: str | None
    ) -> ModelDetailRead:
        record = await self.repo.get_record(model_id)
        if record is None:
            raise AppError(404, "model_not_found", "Model not found.")
        if not record.get("is_reasoning_model"):
            raise AppError(
                422,
                "not_a_reasoning_model",
                "Thinking levels are for reasoning models. Set Reasoning Model to Yes first.",
            )
        if body.parameter in config.RESERVED_THINKING_PARAMETERS:
            raise AppError(
                422, "reserved_parameter", f"'{body.parameter}' is set by the app and can't be a thinking level."
            )
        thinking = {
            "parameter": body.parameter if body.levels else None,
            "levels": [level.model_dump() for level in body.levels],
            "updated_by": updated_by,
            "updated_at": get_utc_now(),
        }
        await self.repo.save_thinking(model_id, thinking)
        return self._to_detail(model_id, {**record, "thinking": thinking})

    def _to_detail(self, model_id: str, record: dict[str, Any]) -> ModelDetailRead:
        spec = to_spec(model_id, record)
        pricing = sorted(record.get("pricing") or [], key=lambda rate: rate["effective_date"])
        current = get_current_rate(pricing, get_latest_today())
        search_pricing = sorted(record.get("search_pricing") or [], key=lambda rate: rate["effective_date"])
        current_search = get_current_rate(search_pricing, get_latest_today())
        return ModelDetailRead(
            id=model_id,
            label=spec.label,
            model_type=spec.model_type,
            is_reasoning_model=spec.is_reasoning_model,
            provider_model_id=spec.provider_model_id,
            provider=spec.provider,
            is_enabled=spec.is_enabled,
            is_available=is_provider_configured(spec.provider),
            billing=spec.billing,
            pricing=[PriceRateRead(**rate) for rate in pricing],
            current_rate=PriceRateRead(**current) if current else None,
            search_pricing=[SearchPriceRateRead(**rate) for rate in search_pricing],
            current_search_rate=SearchPriceRateRead(**current_search) if current_search else None,
            thinking=ThinkingLevelsRead(
                parameter=(record.get("thinking") or {}).get("parameter"),
                levels=[ThinkingLevelItem(**level) for level in (record.get("thinking") or {}).get("levels", [])],
                updated_by=(record.get("thinking") or {}).get("updated_by"),
                updated_at=(record.get("thinking") or {}).get("updated_at"),
            ),
            updated_at=record.get("updated_at"),
        )

    async def list_models(self) -> list[ModelDetailRead]:
        return [self._to_detail(spec.id, record) for spec, record in await self.repo.list_with_records()]

    def _validate(self, body: ModelUpdate) -> tuple[str, str]:
        provider, model = parse_provider_model_id(body.provider_model_id)
        if provider not in config.MODEL_PROVIDERS:
            raise AppError(
                422,
                "unsupported_provider",
                f"Unknown provider '{provider}'. Use one of: {', '.join(config.MODEL_PROVIDERS)}"
                " (e.g. google_genai:gemini-2.5-pro).",
            )
        if not model:
            raise AppError(422, "invalid_model_id", "Add the model name after the colon, e.g. openai:gpt-4.1.")
        if provider in config.RERANK_ONLY_PROVIDERS and body.model_type != "rerank":
            raise AppError(
                422, "rank_only_provider", f"'{provider}' models only rank passages: set Model Type to Rank."
            )
        if provider in config.RERANK_ONLY_PROVIDERS and body.is_reasoning_model:
            raise AppError(
                422, "not_a_reasoning_model", f"'{provider}' rerankers don't think: set Reasoning Model to No."
            )
        if body.model_type == "embed" and provider not in config.EMBED_PROVIDERS:
            raise AppError(
                422,
                "embed_provider_not_supported",
                f"Embed models must be Google models ({', '.join(config.EMBED_PROVIDERS)}), "
                "e.g. google_genai:gemini-embedding-2.",
            )
        if body.model_type in config.TRANSCRIBE_MODEL_TYPES:
            label = config.MODEL_TYPE_LABELS[body.model_type]
            if provider not in config.TRANSCRIBE_PROVIDERS:
                raise AppError(
                    422,
                    "transcribe_provider_not_supported",
                    f"{label} models must be Google models, e.g. google_genai:gemini-3.5-transcribe"
                    f"{'-live' if body.model_type == 'live_transcribe' else ''}.",
                )
        if body.model_type == "live_voice" and provider not in config.LIVE_VOICE_PROVIDERS:
            raise AppError(
                422,
                "live_voice_provider_not_supported",
                "Live Voice models must be Google Gemini Live models, e.g. google_genai:gemini-live-1.",
            )
        if body.model_type == "read_pages" and provider not in config.READ_PAGES_PROVIDERS:
            raise AppError(
                422,
                "read_pages_provider_not_supported",
                "Read Pages models must read images: a Google or OpenAI chat model, e.g. "
                "google_genai:gemini-3.5-flash-lite.",
            )
        billed_per_search = provider in config.RERANK_ONLY_PROVIDERS
        if body.billing == "per_search" and not billed_per_search:
            raise AppError(
                422,
                "billing_mismatch",
                f"'{provider}' models grade passages with tokens, so they are billed per token: "
                "set Billing to Per token.",
            )
        if body.billing == "per_token" and billed_per_search:
            raise AppError(
                422, "billing_mismatch", f"'{provider}' rerankers are billed per search: set Billing to Per search."
            )
        lines = body.search_pricing if body.billing == "per_search" else body.pricing
        if not any(rate.effective_date <= get_latest_today() for rate in lines):
            raise AppError(
                422, "no_current_price", "At least one pricing line must have an effective date of today or earlier."
            )
        return provider, model

    async def _ensure_unique(self, provider_model_id: str, model_type: str, model_id: str | None) -> None:
        """One registry entry per model and type: the same model may be both a chat and a Rank model."""
        for spec, _ in await self.repo.list_with_records():  # also seeds the defaults first
            if spec.provider_model_id == provider_model_id and spec.model_type == model_type and spec.id != model_id:
                raise AppError(
                    409,
                    "model_exists",
                    f"'{spec.label}' already uses {provider_model_id} as a {model_type} model. Update it instead.",
                )

    async def _ensure_one_embed_model(self, body: ModelUpdate, model_id: str | None) -> None:
        """Only one Embed (and one Transcribe, one Live Transcribe) model may be enabled: it is
        the one used for every document, question or recording."""
        if body.model_type not in config.SINGLE_ENABLED_MODEL_TYPES or not body.is_enabled:
            return
        label = config.MODEL_TYPE_LABELS[body.model_type]
        for spec in await self.repo.list_specs():
            if spec.model_type == body.model_type and spec.is_enabled and spec.id != model_id:
                note = (
                    " Changing the Embed model means embedding every document again."
                    if body.model_type == "embed"
                    else ""
                )
                raise AppError(
                    409,
                    f"{body.model_type}_model_enabled",
                    f"'{spec.label}' is the enabled {label} model. Only one can be enabled: disable it first, "
                    f"or save this one switched off.{note}",
                )

    async def create_model(self, body: ModelCreate) -> ModelDetailRead:
        _, model = self._validate(body)
        await self._ensure_unique(body.provider_model_id, body.model_type, None)
        await self._ensure_one_embed_model(body, None)
        model_id = build_slug(model)
        suffix = config.MODEL_ID_SUFFIXES.get(body.model_type)
        if suffix and not model_id.endswith(f"-{suffix}"):
            model_id = build_slug(f"{model}-{suffix}")
        if await self.repo.get_record(model_id) is not None:
            model_id = build_slug(body.provider_model_id)
        if not model_id or await self.repo.get_record(model_id) is not None:
            raise AppError(409, "model_exists", "A model with this id already exists. Update it instead.")
        return await self._save(model_id, body, created_at=get_utc_now())

    async def update_model(self, model_id: str, body: ModelUpdate) -> ModelDetailRead:
        existing = await self.repo.get_record(model_id)
        if existing is None:
            raise AppError(404, "model_not_found", "Model not found.")
        self._validate(body)
        await self._ensure_unique(body.provider_model_id, body.model_type, model_id)
        await self._ensure_one_embed_model(body, model_id)
        return await self._save(
            model_id, body, created_at=existing.get("created_at") or get_utc_now(), thinking=existing.get("thinking")
        )

    async def delete_model(self, model_id: str) -> None:
        """Delete a model. The last enabled chat model is kept, so the picker is never empty.
        Users who had chosen it fall back to the default model."""
        specs = await self.repo.list_specs()
        target = next((spec for spec in specs if spec.id == model_id), None)
        if target is None:
            raise AppError(404, "model_not_found", "Model not found.")
        chat_models = [spec for spec in specs if spec.is_enabled and spec.model_type == "chat"]
        if chat_models == [target]:
            raise AppError(
                409, "last_chat_model", "This is the only enabled chat model. Add or enable another one first."
            )
        await self.repo.delete(model_id)

    async def _save(
        self, model_id: str, body: ModelUpdate, *, created_at: str, thinking: dict[str, Any] | None = None
    ) -> ModelDetailRead:
        dumped = body.model_dump(mode="json")
        record = {
            **dumped,
            # Only the schedule for the model's billing is kept.
            "pricing": dumped["pricing"] if body.billing == "per_token" else [],
            "search_pricing": dumped["search_pricing"] if body.billing == "per_search" else [],
            "provider_model_id": body.provider_model_id,
            # Thinking levels are edited on their own page; a model edit keeps them.
            "thinking": thinking or {"parameter": None, "levels": [], "updated_by": None, "updated_at": None},
            "created_at": created_at,
            "updated_at": get_utc_now(),
        }
        await self.repo.save(model_id, record)
        return self._to_detail(model_id, record)
