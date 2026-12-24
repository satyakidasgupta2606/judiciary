from __future__ import annotations

import datetime as dt
import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

from app import config
from app.domain.parties import split_party_names
from app.schemas.common import ReadModel

Court = Literal["Supreme Court", "High Court", "District Court"]  # COURT_OPTIONS


class CaseLawyer(BaseModel):
    """One lawyer on one side of a case. Inactive: no longer appearing for that side;
    kept for the record but not sent to the assistant."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=config.LAWYER_NAME_MAX_CHARS)
    is_active: bool = True


class CaseParty(BaseModel):
    """One petitioner or respondent's details (New Writ Petition: for the Memo of Parties).
    Only the name is required; a respondent is often an authority with a designation."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=config.CASE_PARTY_FIELD_MAX_CHARS)
    date_of_birth: str = Field(default="", description="YYYY-MM-DD")
    age: int | None = Field(default=None, ge=0, le=config.WITNESS_AGE_MAX, description="In years; from DoB if given")
    parentage: str = Field(
        default="", max_length=config.CASE_PARTY_FIELD_MAX_CHARS, description="Parentage or designation"
    )
    address: str = Field(default="", max_length=config.ADVOCATE_ADDRESS_MAX_CHARS)
    police_station: str = Field(default="", max_length=config.CASE_PARTY_FIELD_MAX_CHARS)
    district: str = Field(default="", max_length=config.CASE_PARTY_FIELD_MAX_CHARS)
    state: str = Field(default="", max_length=config.STATE_NAME_MAX_CHARS, description="From Master -> States")
    pin: str = Field(default="", description="6-digit PIN code")
    email: str = Field(default="", max_length=config.ADVOCATE_EMAIL_MAX_CHARS)

    @field_validator("date_of_birth")
    @classmethod
    def _check_birth(cls, value: str) -> str:
        if not value:
            return value
        try:
            born = dt.date.fromisoformat(value)
        except ValueError as error:
            raise ValueError("Date of Birth must be YYYY-MM-DD") from error
        if born > dt.date.today():
            raise ValueError("Date of Birth can't be in the future")
        return value

    @field_validator("pin")
    @classmethod
    def _check_pin(cls, value: str) -> str:
        if value and not re.fullmatch(config.PIN_CODE_PATTERN, value):
            raise ValueError("PIN Code must be 6 digits, not starting with 0")
        return value

    @field_validator("email")
    @classmethod
    def _check_email(cls, value: str) -> str:
        if value and not re.fullmatch(config.ADVOCATE_EMAIL_PATTERN, value):
            raise ValueError("Enter a valid Email ID")
        return value

    @model_validator(mode="after")
    def _age_from_birth(self) -> CaseParty:
        if self.date_of_birth:
            born, today = dt.date.fromisoformat(self.date_of_birth), dt.date.today()
            self.age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
        return self


def to_case_lawyers(value: Any) -> Any:
    """Cases saved before lawyers were rows hold one text per side ('A; B' or one per
    line): split it into active rows. Lists are left for validation."""
    if isinstance(value, str):
        names = [name.strip() for name in re.split(config.LEGACY_LAWYER_SEPARATORS, value)]
        return [{"name": name, "is_active": True} for name in names if name]
    return value if value is not None else []


class CaseUpdate(BaseModel):
    """Editable fields. The case number identifies the case and is set only on create."""

    model_config = ConfigDict(str_strip_whitespace=True)

    court: Court
    case_name: str = Field(default="", max_length=config.CASE_NAME_MAX_CHARS)
    short_case_name: str = Field(min_length=1, max_length=config.SHORT_CASE_NAME_MAX_CHARS)
    petitioners: str = Field(default="", max_length=config.CASE_PARTY_TEXT_MAX_CHARS)
    petitioner_lawyers: list[CaseLawyer] = Field(default_factory=list, max_length=config.CASE_LAWYERS_MAX_COUNT)
    respondents: str = Field(default="", max_length=config.CASE_PARTY_TEXT_MAX_CHARS)
    respondent_lawyers: list[CaseLawyer] = Field(default_factory=list, max_length=config.CASE_LAWYERS_MAX_COUNT)
    petitioner_details: list[CaseParty] = Field(
        default_factory=list, max_length=config.CASE_PARTY_DETAILS_MAX_COUNT, description="Each petitioner's details"
    )
    respondent_details: list[CaseParty] = Field(
        default_factory=list, max_length=config.CASE_PARTY_DETAILS_MAX_COUNT, description="Each respondent's details"
    )
    key_issues: list[str] = Field(default_factory=list, max_length=config.KEY_ISSUE_MAX_COUNT)
    case_description: str = Field(default="", max_length=config.CASE_DESCRIPTION_MAX_CHARS)

    @field_validator("petitioner_lawyers", "respondent_lawyers", mode="before")
    @classmethod
    def _upgrade_lawyers(cls, value: Any) -> Any:
        return to_case_lawyers(value)

    @field_validator("petitioner_lawyers", "respondent_lawyers")
    @classmethod
    def _one_row_per_lawyer(cls, value: list[CaseLawyer]) -> list[CaseLawyer]:
        names = [lawyer.name.lower() for lawyer in value]
        if len(names) != len(set(names)):
            raise ValueError("a lawyer is listed twice on the same side")
        return value

    @field_validator("key_issues")
    @classmethod
    def _clean_issues(cls, value: list[str]) -> list[str]:
        return [v.strip()[: config.KEY_ISSUE_MAX_CHARS] for v in value if v and v.strip()]


class CaseCreate(CaseUpdate):
    case_number: str = Field(min_length=1, max_length=config.CASE_NUMBER_MAX_CHARS)


class CaseRead(ReadModel):
    """Lawyers come back as rows, cases saved before rows included (see to_case_lawyers)."""

    id: str
    case_number: str
    court: str = ""
    case_name: str = ""
    short_case_name: str = ""
    petitioners: str = ""
    petitioner_lawyers: list[CaseLawyer] = Field(default_factory=list)
    respondents: str = ""
    respondent_lawyers: list[CaseLawyer] = Field(default_factory=list)
    petitioner_details: list[CaseParty] = Field(default_factory=list)
    respondent_details: list[CaseParty] = Field(default_factory=list)
    key_issues: list[str] = Field(default_factory=list)
    case_description: str = ""
    updated_at: str | None = None

    @field_validator("petitioner_lawyers", "respondent_lawyers", mode="before")
    @classmethod
    def _upgrade_lawyers(cls, value: Any) -> Any:
        return to_case_lawyers(value)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def petitioner_names(self) -> list[str]:
        """Each petitioner, split from `petitioners` (e.g. for "filed by" on uploads)."""
        return split_party_names(self.petitioners)

    @computed_field  # type: ignore[prop-decorator]
    @property
    def respondent_names(self) -> list[str]:
        return split_party_names(self.respondents)
