"""Model specs, provider settings and the client factory.

Which models exist is data in Firestore (`models`, edited by admins; see
app/repositories/models.py). How a thinking level maps to each provider's
reasoning setting is data here, not scattered through call sites. Every client is built with a timeout, an
output cap (`max_tokens`) and a single retry layer (`max_retries`).
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from functools import lru_cache
from typing import Any, Literal, Protocol

from langchain.chat_models import init_chat_model
from langchain_core.language_models import BaseChatModel

from app import config
from app.core.errors import AppError

Provider = Literal["google_genai", "openai", "groq", "cohere"]  # same values as config.MODEL_PROVIDERS


ModelType = Literal["chat", "embed", "rerank", "transcribe", "live_transcribe", "read_pages", "live_voice"]
Billing = Literal["per_token", "per_search"]  # same values as config.BILLING_TYPES  # same values as config.MODEL_TYPES


@dataclass(frozen=True)
class ModelSpec:
    """One model in the registry (Firestore `models`, edited by admins)."""

    id: str  # stable id the client sends
    label: str  # shown in the UI and stored with answers
    model: str  # provider model name
    provider: Provider
    is_reasoning_model: bool = False  # thinks before answering: its thinking levels apply
    is_enabled: bool = True
    model_type: ModelType = "chat"  # only chat models appear in the model picker
    billing: Billing = "per_token"  # per_search: hosted rerankers (Cohere), metered in searches
    # Thinking levels an admin set (Master -> Thinking Levels): the parameter they are
    # sent as and (name, value) pairs in display order. None/empty: no thinking setting.
    thinking_parameter: str | None = None
    thinking_levels: tuple[tuple[str, str], ...] = ()

    @property
    def provider_model_id(self) -> str:
        """The string passed to init_chat_model: '<provider>:<model>'."""
        return f"{self.provider}:{self.model}"


_INTEGER = re.compile(r"-?\d+")


def to_parameter_value(value: str) -> int | str:
    """A value of only digits (optionally negative, e.g. -1 for a dynamic budget) is sent as a number."""
    text = value.strip()
    return int(text) if _INTEGER.fullmatch(text) else text


def find_thinking_value(spec: ModelSpec, level_name: str | None) -> str | None:
    """The value of a named level (case-insensitive), or None if it has none of that name."""
    if not level_name:
        return None
    for name, value in spec.thinking_levels:
        if name.lower() == level_name.strip().lower():
            return value
    return None


def choose_background_level(spec: ModelSpec, preferred_name: str) -> str | None:
    """For calls nobody chose a level for: the configured level, or else the model's first level."""
    if not spec.is_reasoning_model or not spec.thinking_levels:
        return None
    if find_thinking_value(spec, preferred_name) is not None:
        return preferred_name
    return spec.thinking_levels[0][0]


def parse_provider_model_id(provider_model_id: str) -> tuple[str, str]:
    """'google_genai:gemini-2.5-flash-lite' -> ('google_genai', 'gemini-2.5-flash-lite')."""
    provider, _, model = provider_model_id.strip().partition(":")
    return provider.strip(), model.strip()


def build_provider_kwargs(spec: ModelSpec, thinking_level: str | None) -> dict[str, Any]:
    """Provider settings for one call (§ LC 3: data, not call sites).

    `thinking_level` is a level *name*; its value goes under the model's thinking
    parameter. No level (or a model without levels) sends no thinking setting, so
    the model uses its own default.
    """
    kwargs: dict[str, Any] = {}
    if spec.provider == "openai":
        kwargs["stream_usage"] = True
    if spec.provider == "groq" and spec.is_reasoning_model:
        kwargs["reasoning_format"] = "hidden"  # keep the model's thinking out of the answer text
    value = find_thinking_value(spec, thinking_level) if spec.is_reasoning_model else None
    if value is not None and spec.thinking_parameter:
        kwargs[spec.thinking_parameter] = to_parameter_value(value)
    return kwargs


def get_missing_key_setting(provider: str) -> str | None:
    """The .env setting a provider's key is missing from, or None when it is set."""
    setting = config.PROVIDER_KEY_SETTINGS.get(provider)
    if setting is None:
        return "an API key"
    return None if getattr(config, setting) else setting


def get_api_key(provider: str) -> str:
    """The provider's key; 503 model_not_configured when it is not set on the server."""
    if get_missing_key_setting(provider) is not None:
        raise AppError(
            503,
            "model_not_configured",
            "This model is not configured on the server. Choose another model or ask an administrator.",
        )
    return str(getattr(config, config.PROVIDER_KEY_SETTINGS[provider]))


class ModelFactory(Protocol):
    def __call__(
        self,
        spec: ModelSpec,
        *,
        max_tokens: int,
        temperature: float,
        thinking_level: str | None,
        timeout_seconds: float | None = None,
    ) -> BaseChatModel: ...


class ProviderModelFactory:
    """Builds (and caches) provider clients for registry entries."""

    def __call__(
        self,
        spec: ModelSpec,
        *,
        max_tokens: int,
        temperature: float,
        thinking_level: str | None,
        timeout_seconds: float | None = None,  # None: LLM_TIMEOUT_SECONDS (a long answer may need more)
    ) -> BaseChatModel:
        if spec.provider in config.RERANK_ONLY_PROVIDERS:
            raise AppError(422, "not_a_chat_model", f"{spec.label} only reranks passages; it can't write answers.")
        kwargs = build_provider_kwargs(spec, thinking_level)
        return _build_cached(
            spec.provider,
            spec.model,
            max_tokens,
            temperature,
            tuple(sorted(kwargs.items())),
            get_api_key(spec.provider),
            timeout_seconds or config.LLM_TIMEOUT_SECONDS,
            config.LLM_MAX_RETRIES,
        )


@lru_cache(maxsize=64)
def _build_cached(
    provider: Provider,
    model_name: str,
    max_tokens: int,
    temperature: float,
    provider_kwargs: tuple[tuple[str, Any], ...],
    api_key: str,
    timeout: float,
    max_retries: int,
) -> BaseChatModel:
    model: BaseChatModel = init_chat_model(
        model_name,
        model_provider=provider,
        api_key=api_key,
        temperature=temperature,
        max_tokens=max_tokens,
        timeout=timeout,
        max_retries=max_retries,
        **dict(provider_kwargs),
    )
    return model
