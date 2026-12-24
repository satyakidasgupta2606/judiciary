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


class VoicePresetRead(ReadModel):
    name: str = Field(description="e.g. Charon")
    character: str = Field(description="e.g. Informative")


class MetaRead(ReadModel):
    court_proceedings_category: str
    judgement_category: str
    courts: list[str]
    short_case_name_max_chars: int
    models: list[ModelRead]
    default_model_id: str
    rerank_models: list[ModelRead] = Field(description="Enabled Rank models for 'Rank passages with'")
    read_pages_models: list[ModelRead] = Field(
        default=[], description="Enabled Read Pages models for Chunking settings -> 'Read pages with'"
    )
    chunk_count: RangeRead
    mmr_variety: RangeRead
    chunk_size_chars: RangeRead = Field(description="Chunking settings: characters per chunk")
    chunk_overlap_chars: RangeRead = Field(description="Chunking settings: overlap; must be below the size")
    max_output_tokens: RangeRead
    upload_max_bytes: int
    filed_by_categories: list[str] = Field(description="Folders whose uploads record who filed them")
    analysis_passage_count: int = Field(description="Related passages Analyze Judgement adds to the judgement")
    causelist_types: list[str] = Field(description="Roster: the cause list a hearing is on")
    hearing_duration_minutes: RangeRead = Field(description="Roster: how long a hearing is set down for")
    audio_max_bytes: int
    live_voices: list[VoicePresetRead] = Field(
        default=[], description="Master -> Advocates -> AI voice: the Live Voice model's preset voices"
    )
    transcribe_model_label: str | None = Field(
        default=None, description="The enabled Transcribe model; None: recordings go to OpenAI Whisper"
    )
