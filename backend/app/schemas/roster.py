"""Roster: a case's hearing on a date, in a court, before a bench."""

from __future__ import annotations

import datetime as dt
from typing import Literal, Self

from pydantic import BaseModel, Field, field_validator, model_validator

from app import config
from app.schemas.common import ReadModel

# Keep in step with config.ROSTER_CAUSELIST_TYPES (tests check they match).
CauselistType = Literal["Miscellaneous", "Regular", "Single Judge", "Chamber", "Review/Curative"]
HearingStatus = Literal["scheduled", "rescheduled"]

_DURATION_MIN, _DURATION_MAX = config.ROSTER_DURATION_MINUTES_RANGE


class HearingCreate(BaseModel):
    """The case is picked from the saved cases; its number, court and advocates are copied on."""

    case_id: str = Field(min_length=1, max_length=config.ROSTER_CASE_ID_MAX_CHARS, description="A saved case's id")
    court_no: str = Field(min_length=1, max_length=config.ROSTER_COURT_NO_MAX_CHARS, description="e.g. 1")
    hearing_date: dt.date
    start_time: str = Field(pattern=config.ROSTER_TIME_PATTERN, description="24-hour HH:MM, e.g. 10:30")
    duration_minutes: int = Field(default=config.ROSTER_DURATION_MINUTES_DEFAULT, ge=_DURATION_MIN, le=_DURATION_MAX)
    judge_ids: list[str] = Field(min_length=1, max_length=config.ROSTER_MAX_JUDGES, description="From Master -> Judges")
    lead_judge_id: str | None = Field(default=None, description="The presiding judge: one of judge_ids")
    causelist_type: CauselistType

    @field_validator("case_id", "court_no")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Required.")
        return value

    @field_validator("judge_ids")
    @classmethod
    def _unique(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @model_validator(mode="after")
    def _lead_on_bench(self) -> Self:
        if self.lead_judge_id is not None and self.lead_judge_id not in self.judge_ids:
            raise ValueError("The Lead Judge must be one of the judges.")
        return self


class HearingUpdate(BaseModel):
    """What can change on a scheduled hearing. The case stays (delete and schedule again to
    change it); the date and time move with Reschedule, which keeps the old date in the record."""

    court_no: str = Field(min_length=1, max_length=config.ROSTER_COURT_NO_MAX_CHARS)
    start_time: str = Field(pattern=config.ROSTER_TIME_PATTERN, description="24-hour HH:MM")
    duration_minutes: int = Field(ge=_DURATION_MIN, le=_DURATION_MAX)
    judge_ids: list[str] = Field(min_length=1, max_length=config.ROSTER_MAX_JUDGES)
    lead_judge_id: str | None = Field(default=None, description="The presiding judge: one of judge_ids")
    causelist_type: CauselistType

    @field_validator("court_no")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Required.")
        return value

    @field_validator("judge_ids")
    @classmethod
    def _unique(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @model_validator(mode="after")
    def _lead_on_bench(self) -> Self:
        if self.lead_judge_id is not None and self.lead_judge_id not in self.judge_ids:
            raise ValueError("The Lead Judge must be one of the judges.")
        return self


class HearingReschedule(BaseModel):
    """Moves a hearing to a new date and time; the earlier one is kept, marked rescheduled."""

    hearing_date: dt.date
    start_time: str = Field(pattern=config.ROSTER_TIME_PATTERN)
    reason: str = Field(default="", max_length=config.ROSTER_REASON_MAX_CHARS)


class HearingJudge(BaseModel):
    """The judge's name is kept on the hearing, so it stays if the judge leaves the master."""

    id: str
    name: str
    is_lead: bool = Field(default=False, description="The presiding judge (listed first)")


class HearingRead(ReadModel):
    id: str
    case_id: str | None = Field(default=None, description="None for hearings typed in before cases were picked")
    case_no: str
    court: str = Field(default="", description="The case's court, copied when scheduled")
    petitioner_advocates: list[str] = Field(default_factory=list, description="Active ones, copied when scheduled")
    respondent_advocates: list[str] = Field(default_factory=list, description="Active ones, copied when scheduled")
    court_no: str
    hearing_date: str = Field(description="YYYY-MM-DD")
    start_time: str = Field(description="HH:MM")
    duration_minutes: int
    judges: list[HearingJudge]
    causelist_type: str
    status: HearingStatus = "scheduled"
    rescheduled_to_id: str | None = None
    rescheduled_to_date: str | None = None
    rescheduled_to_time: str | None = None
    rescheduled_from_id: str | None = None
    rescheduled_from_date: str | None = None
    rescheduled_from_time: str | None = Field(default=None, description="HH:MM of the hearing it was moved from")
    reschedule_reason: str = Field(default="", description="Why it moved (on both the earlier and the new hearing)")
    created_at: dt.datetime | None = None
    created_by: str | None = None
