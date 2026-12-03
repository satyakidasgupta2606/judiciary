from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from app import config
from app.schemas.common import ReadModel


class UserRead(ReadModel):
    id: str
    email: str | None
    full_name: str | None = None
    role: str | None = None
    is_admin: bool = Field(default=False, description="May add and update models")


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    full_name: str = Field(min_length=1, max_length=config.FULL_NAME_MAX_CHARS)


class UsageCallRead(ReadModel):
    id: str
    model_label: str
    kind: str = Field(
        description="chat, analysis, rerank, query_embedding or document_embedding (older calls: embedding)"
    )
    input_tokens: int
    output_tokens: int = Field(description="Includes thinking tokens")
    thinking_tokens: int = Field(default=0, description="Part of output_tokens spent thinking")
    total_tokens: int
    is_estimated: bool
    is_cut_off: bool = False
    search_count: int = Field(default=0, description="Searches billed (per-search rerankers)")
    cost_usd: float = Field(default=0.0, description="Taken off the balance (0: unpriced or free)")
    duration_seconds: float | None = Field(default=None, description="How long the step took")
    created_at: str


class UsageSummaryRead(ReadModel):
    input_tokens: int
    output_tokens: int = Field(description="Includes thinking tokens")
    thinking_tokens: int = Field(default=0, description="Part of output_tokens spent thinking")
    total_tokens: int
    call_count: int
    search_count: int = Field(default=0, description="Searches billed by per-search rerankers")
    cost_usd: float = Field(default=0.0, description="Total taken off the balance")
    balance_usd: float = Field(description="What is left to spend (Payment)")
    usd_to_inr_rate: float | None = Field(
        default=None, description="Rupees per US$ in effect today (Master -> Charges); null if none is set"
    )
    recent_calls: list[UsageCallRead]
