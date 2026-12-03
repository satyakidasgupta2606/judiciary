from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app import config
from app.schemas.common import ReadModel
from app.schemas.jobs import JobRead

# pending: in the folder but not embedded yet (e.g. copied in by hand)
# outdated: embedded with an Embed model other than the one now enabled in the model master;
# it isn't searched until it is embedded again.
EmbeddingStatus = Literal["pending", "queued", "embedding", "embedded", "outdated", "failed"]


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
    embedding_error: str | None = None
    source: str | None = None
    # Court proceedings only
    header: str | None = None
    judges: list[str] = Field(default_factory=list)
    hearing_date: str | None = Field(default=None, description="As written in the proceeding, e.g. '10th Jul 2025'")


class DocumentUploadRead(ReadModel):
    document: DocumentRead
    job: JobRead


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


class TranscriptionRead(ReadModel):
    text: str


class DocumentEmbeddingRead(ReadModel):
    category: str
    filename: str
    status: Literal["embedded", "pending"]
    chunk_count: int
    embedded_at: str | None = None


class DocumentEmbeddingsRead(ReadModel):
    items: list[DocumentEmbeddingRead]
    total_count: int
    embedded_count: int
    pending_count: int


class EmbeddingJobCreate(ChunkingCreate):
    mode: Literal["pending", "all"]
    is_confirmed: bool = Field(default=False, description="Required for mode='all' (clears every index first)")
