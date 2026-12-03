from __future__ import annotations

from pydantic import Field

from app.schemas.common import ReadModel


class ModelRead(ReadModel):
    id: str
    label: str
    provider: str = Field(description="e.g. google_genai, openai, groq, cohere")
    is_available: bool
    missing_setting: str | None = Field(
        default=None, description="The server setting its provider key is missing from, e.g. COHERE_API_KEY"
    )
    thinking_levels: list[str] = Field(
        default=[], description="Level names for the Thinking dropdown, in order; empty: the model's own default"
    )


class RangeRead(ReadModel):
    min: int
    max: int
    default: int


class MetaRead(ReadModel):
    court_proceedings_category: str
    judgement_category: str
    courts: list[str]
    short_case_name_max_chars: int
    models: list[ModelRead]
    default_model_id: str
    rerank_models: list[ModelRead] = Field(description="Enabled Rank models for 'Rank passages with'")
    chunk_count: RangeRead
    chunk_size_chars: RangeRead = Field(description="Chunking settings: characters per chunk")
    chunk_overlap_chars: RangeRead = Field(description="Chunking settings: overlap; must be below the size")
    max_output_tokens: RangeRead
    upload_max_bytes: int
    audio_max_bytes: int
