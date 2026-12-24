"""Case -> New Writ Petition."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from app import config
from app.schemas.common import ReadModel


class WritSection(BaseModel):
    """One section's prompt: every part can be changed on the page."""

    model_config = ConfigDict(str_strip_whitespace=True)

    key: str = Field(min_length=1, max_length=40, pattern=r"^[a-z0-9_]+$")
    title: str = Field(min_length=1, max_length=config.WRIT_PETITION_TITLE_MAX_CHARS)
    role: str = Field(default="", max_length=config.WRIT_PETITION_PART_MAX_CHARS)
    task: str = Field(min_length=1, max_length=config.WRIT_PETITION_PART_MAX_CHARS)
    inputs: str = Field(default="", max_length=config.WRIT_PETITION_PART_MAX_CHARS)
    rules: str = Field(default="", max_length=config.WRIT_PETITION_PART_MAX_CHARS)


class WritInput(BaseModel):
    category: str = Field(min_length=1, max_length=config.CATEGORY_MAX_CHARS)
    filename: str = Field(min_length=1, max_length=config.REQUESTED_FILENAME_MAX_CHARS)


class WritPetitionCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str = Field(default="", max_length=config.WRIT_PETITION_TITLE_MAX_CHARS)
    model_id: str = Field(min_length=1, max_length=config.MODEL_ID_MAX_CHARS)
    thinking_level: str | None = Field(default=None, max_length=config.THINKING_LEVEL_NAME_MAX_CHARS)
    read_model_id: str | None = Field(
        default=None,
        max_length=config.MODEL_ID_MAX_CHARS,
        description="Scan first: input PDFs not cleaned yet are cleaned with this Read Pages model; "
        "empty: their text is used as it is",
    )
    is_scanning: bool = Field(default=True, description="Clean input PDFs not cleaned yet before drafting")
    inputs: list[WritInput] = Field(min_length=1, max_length=config.WRIT_PETITION_INPUTS_MAX)
    sections: list[WritSection] = Field(min_length=1, max_length=len(config.WRIT_PETITION_SECTIONS) + 5)


class WritPetitionPart(ReadModel):
    key: str
    title: str
    text: str


class WritPetitionRead(ReadModel):
    id: str
    title: str
    filename: str = Field(description="In the case's Writ Petition folder")
    created_at: str
    model_label: str
    input_files: list[str]
    sections: list[WritPetitionPart]
    is_cut_off: bool = False
    warnings: list[str] = Field(default_factory=list)


class WritPetitionSummary(ReadModel):
    id: str
    title: str
    filename: str
    created_at: str
    model_label: str
    input_files: list[str]
    excerpt: str = Field(default="", description="Where the search words were found (or the opening)")
