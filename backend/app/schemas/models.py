from __future__ import annotations

from datetime import date
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app import config
from app.schemas.common import ReadModel

ProviderName = Literal["google_genai", "openai", "groq", "cohere"]
ModelTypeName = Literal["chat", "embed", "rerank", "transcribe", "live_transcribe", "read_pages", "live_voice"]
BillingName = Literal["per_token", "per_search"]  # same values as config.BILLING_TYPES


class PriceRate(BaseModel):
    """One dated line of a model's pricing schedule."""

    input_usd_per_million_tokens: float = Field(ge=0, le=config.PRICE_USD_PER_MILLION_TOKENS_MAX)
    input_token_limit: int = Field(ge=1, le=config.TOKEN_LIMIT_MAX, description="Most input (context) tokens per call")
    output_usd_per_million_tokens: float = Field(ge=0, le=config.PRICE_USD_PER_MILLION_TOKENS_MAX)
    output_token_limit: int = Field(
        ge=0, le=config.TOKEN_LIMIT_MAX, description="Most output tokens per call; 0 only for Embed models"
    )
    # Live Voice models only (Gemini Live prices sound and pictures apart from text):
    input_audio_usd_per_million_tokens: float | None = Field(
        default=None, ge=0, le=config.PRICE_USD_PER_MILLION_TOKENS_MAX, description="Live Voice: audio input"
    )
    input_video_usd_per_million_tokens: float | None = Field(
        default=None, ge=0, le=config.PRICE_USD_PER_MILLION_TOKENS_MAX, description="Live Voice: image/video input"
    )
    output_audio_usd_per_million_tokens: float | None = Field(
        default=None, ge=0, le=config.PRICE_USD_PER_MILLION_TOKENS_MAX, description="Live Voice: audio output"
    )
    effective_date: date = Field(description="From this date on, this line is the current rate")


_MEDIA_PRICES = (
    "input_audio_usd_per_million_tokens",
    "input_video_usd_per_million_tokens",
    "output_audio_usd_per_million_tokens",
)


class SearchPriceRate(BaseModel):
    """One dated line of a per-search pricing schedule: `price_usd` for every `search_count` searches."""

    price_usd: float = Field(ge=0, le=config.PRICE_USD_MAX, description="US$ for search_count searches")
    search_count: int = Field(ge=1, le=config.SEARCH_COUNT_MAX, description="Searches the price covers, e.g. 1000")
    effective_date: date = Field(description="From this date on, this line is the current rate")


def _sort_by_date(lines: list[Any], what: str) -> list[Any]:
    dates = [line.effective_date for line in lines]
    if len(set(dates)) != len(dates):
        raise ValueError(f"Two {what} lines have the same effective date.")
    return sorted(lines, key=lambda line: line.effective_date)


class ModelUpdate(BaseModel):
    """An admin's model; the registry id is set when the model is added and never changes."""

    model_config = ConfigDict(str_strip_whitespace=True)

    model_type: ModelTypeName = Field(
        description="chat: the model picker; rerank (shown as Rank): Retrieval settings -> Rank passages with"
    )
    is_reasoning_model: bool = Field(description="Thinks before answering: users' Thinking Level applies")
    provider_model_id: str = Field(
        min_length=3,
        max_length=config.PROVIDER_MODEL_ID_MAX_CHARS,
        pattern=r"^[a-z_]+:\S.*$",
        description="Exactly what is passed to init_chat_model: '<provider>:<model-name>'",
    )
    label: str = Field(min_length=1, max_length=config.MODEL_LABEL_MAX_CHARS, description="Display name")
    billing: BillingName = Field(
        default="per_token", description="per_search only for Rank models billed per search (Cohere Rerank)"
    )
    pricing: list[PriceRate] = Field(
        default=[], max_length=config.PRICING_LINE_MAX_COUNT, description="Per-token lines (billing per_token)"
    )
    search_pricing: list[SearchPriceRate] = Field(
        default=[], max_length=config.PRICING_LINE_MAX_COUNT, description="Per-search lines (billing per_search)"
    )
    is_enabled: bool = True

    @field_validator("pricing")
    @classmethod
    def _sort_pricing(cls, value: list[PriceRate]) -> list[PriceRate]:
        return _sort_by_date(value, "pricing")

    @field_validator("search_pricing")
    @classmethod
    def _sort_search_pricing(cls, value: list[SearchPriceRate]) -> list[SearchPriceRate]:
        return _sort_by_date(value, "pricing")

    @model_validator(mode="after")
    def _check_billing(self) -> ModelUpdate:
        if self.billing == "per_search" and self.model_type != "rerank":
            raise ValueError("Per-search billing is only for Rank models.")
        lines = self.search_pricing if self.billing == "per_search" else self.pricing
        if not lines:
            raise ValueError("Add at least one pricing line.")
        # Embed models write no output tokens, so their output price and limit may be 0.
        if self.model_type != "embed" and any(rate.output_token_limit < 1 for rate in self.pricing):
            raise ValueError("Output Token Limit must be 1 or more (it can be 0 only for Embed models).")
        for rate in self.pricing:
            prices = [getattr(rate, name) for name in _MEDIA_PRICES]
            if self.model_type == "live_voice" and any(price is None for price in prices):
                raise ValueError("Live Voice models need the audio input, video input and audio output prices.")
            if self.model_type != "live_voice" and any(price is not None for price in prices):
                raise ValueError("Audio and video prices are only for Live Voice models.")
        return self


class ModelCreate(ModelUpdate):
    pass


class SearchPriceRateRead(ReadModel):
    price_usd: float
    search_count: int
    effective_date: str = Field(description="YYYY-MM-DD")


class PriceRateRead(ReadModel):
    input_usd_per_million_tokens: float
    input_token_limit: int
    output_usd_per_million_tokens: float
    output_token_limit: int
    input_audio_usd_per_million_tokens: float | None = None
    input_video_usd_per_million_tokens: float | None = None
    output_audio_usd_per_million_tokens: float | None = None
    effective_date: str = Field(description="YYYY-MM-DD")


class ThinkingLevelItem(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(
        min_length=1, max_length=config.THINKING_LEVEL_NAME_MAX_CHARS, description="Shown in the Thinking dropdown"
    )
    value: str = Field(
        min_length=1,
        max_length=config.THINKING_LEVEL_VALUE_MAX_CHARS,
        description="Sent to the provider; only digits (or -digits) go as a number",
    )


class ThinkingLevelsUpdate(BaseModel):
    """A reasoning model's thinking levels, in display order. No levels: no thinking setting is sent."""

    model_config = ConfigDict(str_strip_whitespace=True)

    parameter: str | None = Field(
        default=None,
        max_length=config.THINKING_PARAMETER_MAX_CHARS,
        pattern=r"^[a-z_][a-z0-9_]*$",
        description="The init_chat_model parameter, e.g. thinking_level, thinking_budget, reasoning_effort",
    )
    levels: list[ThinkingLevelItem] = Field(default=[], max_length=config.THINKING_LEVEL_MAX_COUNT)

    @model_validator(mode="after")
    def _check_levels(self) -> ThinkingLevelsUpdate:
        if self.levels and not self.parameter:
            raise ValueError("Give the parameter the levels are sent as.")
        names = [level.name.lower() for level in self.levels]
        if len(set(names)) != len(names):
            raise ValueError("Two levels have the same name.")
        return self


class ThinkingLevelsRead(ReadModel):
    parameter: str | None
    levels: list[ThinkingLevelItem]
    updated_by: str | None = None
    updated_at: str | None = None


class ModelDetailRead(ReadModel):
    id: str
    label: str
    model_type: ModelTypeName
    is_reasoning_model: bool
    provider_model_id: str
    provider: ProviderName
    is_enabled: bool
    is_available: bool = Field(description="The provider's API key is configured on the server")
    billing: BillingName
    pricing: list[PriceRateRead] = Field(description="Per-token lines, oldest first (billing per_token)")
    current_rate: PriceRateRead | None = Field(description="The latest line whose effective date has arrived")
    search_pricing: list[SearchPriceRateRead] = Field(description="Per-search lines, oldest first (billing per_search)")
    current_search_rate: SearchPriceRateRead | None
    thinking: ThinkingLevelsRead
    updated_at: str | None = None
