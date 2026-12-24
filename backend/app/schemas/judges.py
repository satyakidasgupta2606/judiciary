"""Master -> Judges: a judge's name, court, dates and background."""

from __future__ import annotations

import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app import config
from app.schemas.common import ReadModel

CourtName = Literal["Supreme Court", "High Court", "District Court"]  # config.COURT_OPTIONS


class JudgeCreate(BaseModel):
    """Name and court are required; dates, when given, must run birth < appointment <= retirement."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=config.JUDGE_NAME_MAX_CHARS)
    court: CourtName
    date_of_birth: date | None = None
    date_of_appointment: date | None = None
    date_of_retirement: date | None = None
    about: str = Field(default="", max_length=config.JUDGE_ABOUT_MAX_CHARS)
    is_chief_justice: bool = False
    email: str = Field(
        default="",
        max_length=config.JUDGE_EMAIL_MAX_CHARS,
        description="The judge's sign-in email: Court Room shows their hearings as Lead Judge",
    )

    @field_validator("email")
    @classmethod
    def _check_email(cls, value: str) -> str:
        value = value.strip().lower()
        if value and not re.match(config.ADVOCATE_EMAIL_PATTERN, value):
            raise ValueError("Email must look like name@example.com")
        return value

    @model_validator(mode="after")
    def _check_dates(self) -> JudgeCreate:
        born, appointed, retired = self.date_of_birth, self.date_of_appointment, self.date_of_retirement
        if born and appointed and appointed <= born:
            raise ValueError("Date of Appointment must be after Date of Birth")
        if born and retired and retired <= born:
            raise ValueError("Date of Retirement must be after Date of Birth")
        if appointed and retired and retired < appointed:
            raise ValueError("Date of Retirement can't be before Date of Appointment")
        return self


class JudgeUpdate(JudgeCreate):
    """Editing a judge."""


class JudgeRead(ReadModel):
    id: str
    name: str
    court: str
    date_of_birth: str | None = None  # YYYY-MM-DD
    date_of_appointment: str | None = None
    date_of_retirement: str | None = None
    about: str = ""
    is_chief_justice: bool = False
    email: str = ""
    has_photo: bool = False  # Master -> Judges -> Photo (optional)
    created_at: str | None = None
    updated_at: str | None = None
