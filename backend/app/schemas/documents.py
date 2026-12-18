from __future__ import annotations

import datetime as dt
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app import config
from app.schemas.chat import PromptMessage
from app.schemas.common import ReadModel
from app.schemas.jobs import JobRead

# pending: in the folder but not embedded yet (e.g. copied in by hand)
# outdated: embedded with an Embed model other than the one now enabled in the model master;
# it isn't searched until it is embedded again.
EmbeddingStatus = Literal["pending", "queued", "embedding", "embedded", "outdated", "failed"]
CleaningStatus = Literal["not_done", "cleaning", "cleaned", "not_required"]


class FolderRead(ReadModel):
    name: str = Field(description="Kebab-case folder name; also the category id")
    label: str
    is_built_in: bool


class FolderCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(
        min_length=1,
        max_length=config.FOLDER_LABEL_MAX_CHARS,
        description="Any text; saved as a kebab-case folder name",
    )


class DocumentRead(ReadModel):
    id: str
    category: str
    filename: str
    uploaded_at: str | None = None
    embedding_status: EmbeddingStatus
    chunk_count: int | None = None
    chunk_size_chars: int | None = Field(
        default=None, description="The Chunk Size it was embedded with (None: embedded before this was recorded)"
    )
    chunk_overlap_chars: int | None = Field(default=None, description="The Chunk Overlap it was embedded with")
    char_count: int | None = Field(
        default=None, description="Characters of text extracted (what is chunked); None if it couldn't be read"
    )
    embedding_error: str | None = None
    source: str | None = None
    embedded_chunk_count: int | None = Field(
        default=None, description="While embedding: chunks embedded so far (with total_chunk_count, e.g. 120/512)"
    )
    total_chunk_count: int | None = Field(default=None, description="While embedding: chunks in all")
    cleaning_status: CleaningStatus = Field(
        default="not_done",
        description="not_done: a PDF not checked yet (not embedded until it is); cleaning; cleaned: a copy "
        "with its scanned, handwritten or garbled pages written out is embedded; not_required: the "
        "original is embedded",
    )
    cleaning_error: str | None = Field(default=None, description="Why the last cleaning failed")
    cleaned_pages: list[int] = Field(default_factory=list, description="Pages (1-based) replaced in the cleaned copy")
    read_page_done: int | None = Field(
        default=None, description="While cleaning: pages read so far by the Read Pages model"
    )
    read_page_total: int | None = Field(default=None, description="While cleaning: pages to read")
    page_count: int | None = Field(default=None, description="A PDF's pages (known once checked)")
    pages_read_count: int = Field(default=0, description="Image or garbled pages read by the Read Pages model")
    pages_unread_count: int = Field(
        default=0, description="Image or garbled pages left unread: no Read Pages model was enabled"
    )
    read_model_label: str | None = Field(default=None, description="The model that read the image pages")
    pages_failed: list[int] = Field(
        default_factory=list, description="Pages (1-based) the model returned nothing for: kept with their own text"
    )
    pages_failed_reason: str | None = Field(default=None, description="Why, as the provider said (e.g. RECITATION)")
    hearing_date_iso: str | None = Field(
        default=None, description="Court proceedings: the hearing date as YYYY-MM-DD, when it can be read"
    )
    petitioner_advocates: list[str] = Field(default_factory=list, description="Court proceedings: for the petitioner")
    respondent_advocates: list[str] = Field(default_factory=list, description="Court proceedings: for the respondent")
    filed_by_side: str | None = Field(default=None, description="Writ petitions, affidavits: petitioner or respondent")
    filed_by: list[str] = Field(default_factory=list, description="The parties who filed it (one side only)")
    summary_of: str | None = Field(
        default=None, description="For a saved summary: the filename of the document it summarises (same folder)"
    )
    has_prompt: bool = Field(default=False, description="A saved summary whose prompt was kept (Prompt button)")
    summary_model_label: str | None = Field(default=None, description="For a saved summary: the model that wrote it")
    summary_thinking_label: str | None = Field(
        default=None, description="For a saved summary: its thinking level (none: not a thinking model)"
    )
    # Court proceedings only
    header: str | None = None
    judges: list[str] = Field(default_factory=list)
    hearing_date: str | None = Field(default=None, description="As written in the proceeding, e.g. '10th Jul 2025'")


class DocumentUploadRead(ReadModel):
    document: DocumentRead
    job: JobRead | None = Field(default=None, description="None: nothing runs on upload (clean it, then embed it)")


class CleaningCreate(BaseModel):
    """The scanner icon: check a PDF's pages and clean those that need it."""

    model_config = ConfigDict(str_strip_whitespace=True)

    read_model_id: str | None = Field(
        default=None,
        max_length=config.MODEL_ID_MAX_CHARS,
        description="The Read Pages model (Chunking settings -> Read pages with); omitted: the first enabled one",
    )


class ChunkingCreate(BaseModel):
    """How a document is split before embedding (Documents -> Chunking settings)."""

    chunk_size_chars: int = Field(
        default_factory=lambda: config.CHUNK_SIZE_DEFAULT,
        ge=config.CHUNK_SIZE_RANGE[0],
        le=config.CHUNK_SIZE_RANGE[1],
        description="Characters per chunk",
    )
    chunk_overlap_chars: int = Field(
        default_factory=lambda: config.CHUNK_OVERLAP_DEFAULT,
        ge=config.CHUNK_OVERLAP_RANGE[0],
        le=config.CHUNK_OVERLAP_RANGE[1],
        description="Characters shared by neighbouring chunks; must be less than chunk_size_chars",
    )

    @model_validator(mode="after")
    def _check_overlap(self) -> ChunkingCreate:
        if self.chunk_overlap_chars >= self.chunk_size_chars:
            raise ValueError("chunk_overlap_chars must be less than chunk_size_chars")
        return self


class TranscriptCreate(ChunkingCreate):
    model_config = ConfigDict(str_strip_whitespace=True)

    label: str = Field(min_length=1, max_length=config.TRANSCRIPT_LABEL_MAX_CHARS)
    text: str = Field(min_length=1, max_length=config.TRANSCRIPT_TEXT_MAX_CHARS)


class FiledByUpdate(BaseModel):
    """Who filed a writ petition or affidavit: one side's parties. No side and no names clears it."""

    model_config = ConfigDict(extra="forbid")

    filed_by_side: str | None = Field(default=None, max_length=config.CATEGORY_MAX_CHARS)
    filed_by: list[str] = Field(default_factory=list, max_length=config.CASE_LAWYERS_MAX_COUNT)


class ProceedingPeopleUpdate(BaseModel):
    """Who was in a court proceeding: judges (Judges master) and each side's advocates (the case's)."""

    model_config = ConfigDict(extra="forbid")

    judges: list[str] = Field(default_factory=list, max_length=config.CASE_LAWYERS_MAX_COUNT)
    petitioner_advocates: list[str] = Field(default_factory=list, max_length=config.CASE_LAWYERS_MAX_COUNT)
    respondent_advocates: list[str] = Field(default_factory=list, max_length=config.CASE_LAWYERS_MAX_COUNT)
    hearing_date: dt.date | None = Field(default=None, description="None: read from the document's text")


class SummaryCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    model_id: str = Field(min_length=1, max_length=config.MODEL_ID_MAX_CHARS)
    # Chunking settings -> Thinking for summary: one of the model's level names; omitted, or a
    # name the model doesn't have: config.BACKGROUND_THINKING_LEVEL.
    thinking_level: str | None = Field(default=None, max_length=config.THINKING_LEVEL_MAX_CHARS)


class SummaryPromptCall(ReadModel):
    """One model call behind a summary: its prompt as sent (document text cut for viewing)."""

    label: str = Field(description="The document / Part 2 of 5 of the document / The overview")
    messages: list[PromptMessage]
    is_truncated: bool = Field(default=False, description="Cut to SUMMARY_PROMPT_VIEW_MAX_CHARS for viewing")


class SummarySave(ChunkingCreate):
    """Save a summary as a text document under its original (and embed it), with its prompt."""

    summary: str = Field(min_length=1, max_length=config.SUMMARY_MAX_CHARS)
    model_label: str = Field(default="", max_length=config.MODEL_ID_MAX_CHARS)
    thinking_label: str = Field(default="", max_length=config.MODEL_ID_MAX_CHARS, description="e.g. Low, none")
    prompt: list[SummaryPromptCall] = Field(
        default_factory=list,
        max_length=config.SUMMARY_PROMPT_MAX_CALLS,
        description="The prompt it was written with (from the summary), kept for its Prompt button",
    )


class SummaryPromptRead(ReadModel):
    """A saved summary's prompt: each model call, in order."""

    filename: str
    calls: list[SummaryPromptCall]


class SummaryRead(ReadModel):
    """A summary of one document. Not saved: copy it if you want to keep it."""

    filename: str
    summary: str
    model_label: str
    document_chars: int = Field(description="Characters in the document's text")
    sent_chars: int = Field(description="Characters summarised (less when a very long document was cut)")
    part_count: int = Field(default=1, description="Parts the document was written up in (1: a short document)")
    thinking_label: str = Field(
        description='The thinking level used: its name, "model\'s default" (no levels set) or "none"'
    )
    max_output_tokens: int = Field(
        description="Each part's limit: the model's own Output Token Limit (no cap of the app's own)"
    )
    input_tokens: int
    output_tokens: int
    cost_micro_usd: int
    is_cut_off: bool = Field(description="The summary reached its limit and may end mid-sentence")
    warnings: list[str] = Field(default_factory=list)
    prompt: list[SummaryPromptCall] = Field(default_factory=list, description="Each model call's prompt, in order")


class TranscriptionRead(ReadModel):
    text: str
    model_label: str = Field(description="The model that transcribed it")
    has_speakers: bool = Field(default=False, description="Written as 'Speaker 1: ...' paragraphs")


class DocumentEmbeddingRead(ReadModel):
    category: str
    filename: str
    status: Literal["embedded", "pending", "not_cleaned"]
    chunk_count: int
    embedded_at: str | None = None


class DocumentEmbeddingsRead(ReadModel):
    items: list[DocumentEmbeddingRead]
    total_count: int
    embedded_count: int
    pending_count: int
    not_cleaned_count: int = Field(default=0, description="PDFs not cleaned yet: not embedded until they are")


class EmbeddingJobCreate(ChunkingCreate):
    mode: Literal["pending", "all"]
    is_confirmed: bool = Field(default=False, description="Required for mode='all' (clears every index first)")
