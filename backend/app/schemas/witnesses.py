"""Court Room -> Witness: a case's witnesses and the hearings they are to appear at."""

from __future__ import annotations

import datetime as dt
import re

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app import config
from app.schemas.common import ReadModel


class WitnessHearing(BaseModel):
    """One date and time the witness is to appear."""

    date: dt.date
    time: str = Field(description="HH:MM, 24-hour")

    @field_validator("time")
    @classmethod
    def _check_time(cls, value: str) -> str:
        if not re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", value):
            raise ValueError("Time must be HH:MM")
        return value


class WitnessCreate(BaseModel):
    """Only the name is required; the other fields are checked when filled in."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=config.LAWYER_NAME_MAX_CHARS)
    gender: str = Field(default="", description="Male, Female or Other")
    date_of_birth: dt.date | None = None
    age: int | None = Field(default=None, ge=0, le=config.WITNESS_AGE_MAX, description="In years")
    address: str = Field(default="", max_length=config.ADVOCATE_ADDRESS_MAX_CHARS)
    state: str = Field(default="", max_length=config.STATE_NAME_MAX_CHARS, description="From Master -> States")
    pin: str = Field(default="", description="6-digit PIN code")
    hearings: list[WitnessHearing] = Field(default=[], max_length=config.WITNESS_HEARINGS_MAX)

    @field_validator("gender")
    @classmethod
    def _check_gender(cls, value: str) -> str:
        if value and value not in config.WITNESS_GENDERS:
            raise ValueError("Choose Male, Female or Other")
        return value

    @field_validator("date_of_birth")
    @classmethod
    def _check_birth(cls, value: dt.date | None) -> dt.date | None:
        if value and value > dt.date.today():
            raise ValueError("Date of Birth can't be in the future")
        return value

    @field_validator("pin")
    @classmethod
    def _check_pin(cls, value: str) -> str:
        if value and not re.fullmatch(config.PIN_CODE_PATTERN, value):
            raise ValueError("Pin must be 6 digits, not starting with 0")
        return value

    @model_validator(mode="after")
    def _age_from_birth(self) -> WitnessCreate:
        """With a Date of Birth, the age is worked out from it."""
        if self.date_of_birth:
            self.age = age_on(self.date_of_birth, dt.date.today())
        return self


def age_on(born: dt.date, day: dt.date) -> int:
    return day.year - born.year - ((day.month, day.day) < (born.month, born.day))


class WitnessRead(ReadModel):
    id: str
    name: str
    gender: str = ""
    date_of_birth: str | None = None
    age: int | None = None
    address: str = ""
    state: str = ""
    pin: str = ""
    hearings: list[WitnessHearing] = Field(default_factory=list)
    created_at: str | None = None
    updated_at: str | None = None
