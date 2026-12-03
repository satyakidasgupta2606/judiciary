from __future__ import annotations

from pydantic import BaseModel, Field

from app import config
from app.schemas.common import ReadModel


class AnalysisCreate(BaseModel):
    judgement_filename: str = Field(min_length=1, max_length=config.REQUESTED_FILENAME_MAX_CHARS)
    model_id: str = Field(min_length=1, max_length=config.MODEL_ID_MAX_CHARS)
    thinking_level: str | None = Field(
        default=None,
        max_length=config.THINKING_LEVEL_NAME_MAX_CHARS,
        description="A level name of the model; empty: the model's own default",
    )
    rerank_model_id: str | None = Field(
        default=None,
        max_length=config.MODEL_ID_MAX_CHARS,
        description="A Rank model that reorders the related case material; empty: similarity order",
    )
    max_output_tokens: int = Field(
        default=config.MAX_OUTPUT_TOKENS_DEFAULT,
        ge=config.MAX_OUTPUT_TOKENS_RANGE[0],
        le=config.MAX_OUTPUT_TOKENS_RANGE[1],
        description="Longest critique; capped by the model's own output limit",
    )


class AnalysisRead(ReadModel):
    id: str
    judgement_filename: str
    model_label: str
    created_at: str
    text: str
    is_cut_off: bool = False
    warnings: list[str] = Field(default_factory=list)


class JudgementRead(ReadModel):
    filename: str
