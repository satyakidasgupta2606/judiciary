"""LLM model registry in Firestore (`models`), edited by admins.

The registry is read on every request that uses a model, so an admin's change
takes effect at once. When the collection is empty it is seeded with
config.DEFAULT_MODELS and their published prices.
"""

from __future__ import annotations

from typing import Any

from app import config
from app.core.errors import AppError
from app.llm.models import ModelSpec, parse_provider_model_id
from app.repositories.base import Repository, get_utc_now
from app.repositories.list_cache import drop_cached, get_cached, put_cached


def upgrade_record(model_id: str, record: dict[str, Any]) -> dict[str, Any] | None:
    """The record in the current shape, or None if it already is.

    Model Type "embedding" is renamed "embed". The first registry version stored
    `provider`, `model` and `supports_thinking` and had no model type or pricing;
    those records are rewritten on first read.
    Seeded models get their default prices; others get an empty schedule for an
    admin to fill in under Update Model.
    """
    legacy_type = config.LEGACY_MODEL_TYPES.get(record.get("model_type", ""))
    if legacy_type:  # e.g. "embedding" -> "embed"
        upgraded = {**record, "model_type": legacy_type, "updated_at": get_utc_now()}
        return upgrade_record(model_id, upgraded) or upgraded
    if "provider_model_id" in record:
        if "thinking" in record:
            return None
        # Registry version 2 had no thinking levels: add the defaults (or none).
        return {**record, "thinking": _default_thinking(model_id), "updated_at": get_utc_now()}
    upgraded = {key: value for key, value in record.items() if key not in ("provider", "model", "supports_thinking")}
    upgraded |= {
        "provider_model_id": f"{record.get('provider', '')}:{record.get('model', '')}",
        "is_reasoning_model": bool(record.get("is_reasoning_model", record.get("supports_thinking", False))),
        "model_type": record.get("model_type", "chat"),
        "pricing": record.get("pricing") or _default_pricing(model_id),
        "thinking": record.get("thinking") or _default_thinking(model_id),
        "updated_at": get_utc_now(),
    }
    return upgraded


def _default_pricing(model_id: str) -> list[dict[str, Any]]:
    seeded = config.DEFAULT_PRICING.get(model_id)
    return [{**seeded, "effective_date": config.DEFAULT_PRICING_EFFECTIVE_DATE}] if seeded else []


def _default_search_pricing(model_id: str) -> list[dict[str, Any]]:
    seeded = config.DEFAULT_SEARCH_PRICING.get(model_id)
    return [{**seeded, "effective_date": config.DEFAULT_PRICING_EFFECTIVE_DATE}] if seeded else []


def _default_thinking(model_id: str) -> dict[str, Any]:
    seeded = config.DEFAULT_THINKING.get(model_id)
    if seeded is None:
        return {"parameter": None, "levels": [], "updated_by": None, "updated_at": None}
    return {**seeded, "updated_by": None, "updated_at": None}


def to_spec(model_id: str, record: dict[str, Any]) -> ModelSpec:
    provider, model = parse_provider_model_id(record["provider_model_id"])
    return ModelSpec(
        id=model_id,
        label=record["label"],
        model=model,
        provider=provider,  # type: ignore[arg-type]  # validated when saved
        is_reasoning_model=bool(record.get("is_reasoning_model", False)),
        is_enabled=bool(record.get("is_enabled", True)),
        model_type=record.get("model_type", "chat"),
        billing=record.get("billing", "per_token"),
        thinking_parameter=(record.get("thinking") or {}).get("parameter"),
        thinking_levels=tuple(
            (str(level["name"]), str(level["value"])) for level in (record.get("thinking") or {}).get("levels", [])
        ),
    )


class ModelRepository(Repository):
    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_MODELS)

    async def _seed(self) -> list[tuple[ModelSpec, dict[str, Any]]]:
        now = get_utc_now()
        seeded = []
        for model in config.DEFAULT_MODELS:
            model_id = str(model["id"])
            record = {
                "label": model["label"],
                "model_type": model.get("model_type", "chat"),
                "is_reasoning_model": bool(model["is_reasoning_model"]),
                "provider_model_id": model["provider_model_id"],
                "is_enabled": True,
                "billing": model.get("billing", "per_token"),
                "pricing": _default_pricing(model_id),
                "search_pricing": _default_search_pricing(model_id),
                "thinking": _default_thinking(model_id),
                "created_at": now,
                "updated_at": now,
            }
            await self._collection().document(model_id).set(record)
            seeded.append((to_spec(model_id, record), record))  # read back, so the spec has its thinking levels
        return seeded

    async def list_with_records(self) -> list[tuple[ModelSpec, dict[str, Any]]]:
        """Every model with its stored record, ordered by label (kept per process for a while:
        nearly every request asks which models are enabled)."""
        cached = get_cached(self.db, config.COLLECTION_MODELS)
        if cached is not None:
            return [(to_spec(str(item["id"]), item["record"]), item["record"]) for item in cached]
        found = await self._read_all()
        put_cached(
            self.db,
            config.COLLECTION_MODELS,
            [{"id": spec.id, "record": record} for spec, record in found],
            seconds=config.MODEL_LIST_CACHE_SECONDS,
        )
        return found

    async def _read_all(self) -> list[tuple[ModelSpec, dict[str, Any]]]:
        found = []
        async for snapshot in self._collection().stream():
            record = snapshot.to_dict() or {}
            upgraded = upgrade_record(snapshot.id, record)
            if upgraded is not None:
                await self._collection().document(snapshot.id).set(upgraded)
                record = upgraded
            found.append((to_spec(snapshot.id, record), record))
        if not found:
            found = await self._seed()
        return sorted(found, key=lambda item: item[0].label.lower())

    async def list_specs(self) -> list[ModelSpec]:
        return [spec for spec, _ in await self.list_with_records()]

    async def get_record(self, model_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(model_id).get()
        if not snapshot.exists:
            return None
        record = snapshot.to_dict() or {}
        return upgrade_record(model_id, record) or record

    async def get_enabled_spec(self, model_id: str, *, model_type: str = "chat") -> ModelSpec:
        """The model a request asked for; 422 if it is unknown, switched off or of another type."""
        for spec in await self.list_specs():
            if spec.id == model_id:
                if not spec.is_enabled:
                    raise AppError(422, "model_disabled", f"'{spec.label}' is switched off. Choose another model.")
                if spec.model_type != model_type:
                    code = {"chat": "not_a_chat_model", "rerank": "not_a_rank_model"}.get(
                        model_type, f"not_a_{model_type}_model"
                    )
                    raise AppError(
                        422,
                        code,
                        f"'{spec.label}' is not a {config.MODEL_TYPE_LABELS.get(model_type, model_type)} model.",
                    )
                return spec
        raise AppError(422, "unknown_model", f"Unknown model '{model_id}'.")

    async def get_single_enabled_spec(self, model_type: str) -> ModelSpec | None:
        """The enabled model of a type only one may be enabled of (Embed, Transcribe, Live
        Transcribe). None if there is none."""
        return next(
            (spec for spec in await self.list_specs() if spec.model_type == model_type and spec.is_enabled), None
        )

    async def get_embed_spec(self) -> ModelSpec | None:
        """The enabled Embed model: the one documents and questions are embedded with
        (Master allows only one to be enabled). None if there is none."""
        return next((spec for spec in await self.list_specs() if spec.model_type == "embed" and spec.is_enabled), None)

    async def save(self, model_id: str, record: dict[str, Any]) -> None:
        await self._collection().document(model_id).set(record)
        drop_cached(self.db, config.COLLECTION_MODELS)

    async def save_thinking(self, model_id: str, thinking: dict[str, Any]) -> None:
        await self._collection().document(model_id).set({"thinking": thinking}, merge=True)
        drop_cached(self.db, config.COLLECTION_MODELS)

    async def delete(self, model_id: str) -> None:
        await self._collection().document(model_id).delete()
        drop_cached(self.db, config.COLLECTION_MODELS)
