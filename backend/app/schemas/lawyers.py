"""Master -> Advocates (stored as the lawyers list): an advocate's name and contact details."""

from __future__ import annotations

import re

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app import config
from app.schemas.common import ReadModel


def _check_pattern(value: str, pattern: str, message: str) -> str:
    if value and not re.fullmatch(pattern, value):
        raise ValueError(message)
    return value


class LawyerCreate(BaseModel):
    """Only the name is required; the other fields are checked when filled in."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=config.LAWYER_NAME_MAX_CHARS)
    aor_code: str = Field(
        default="", max_length=config.ADVOCATE_AOR_CODE_MAX_CHARS, description="Advocate-on-Record code"
    )
    mobile: str = Field(default="", description="10 digits starting 6-9, optionally with +91")
    email: str = Field(default="", max_length=config.ADVOCATE_EMAIL_MAX_CHARS)
    address: str = Field(default="", max_length=config.ADVOCATE_ADDRESS_MAX_CHARS)
    state: str = Field(default="", max_length=config.STATE_NAME_MAX_CHARS, description="From Master -> States")
    pin: str = Field(default="", description="6-digit PIN code")
    voice: str = Field(
        default="",
        description="The Live Voice preset the AI advocate speaks in for them (Master -> Advocates); empty: default",
    )

    @field_validator("voice")
    @classmethod
    def _check_voice(cls, value: str) -> str:
        if value and value not in config.LIVE_VOICE_PRESETS:
            raise ValueError("Choose one of the listed voices")
        return value

    @field_validator("mobile")
    @classmethod
    def _check_mobile(cls, value: str) -> str:
        return _check_pattern(value, config.ADVOCATE_MOBILE_PATTERN, "Mobile No must be 10 digits starting 6-9")

    @field_validator("email")
    @classmethod
    def _check_email(cls, value: str) -> str:
        return _check_pattern(value, config.ADVOCATE_EMAIL_PATTERN, "Email must look like name@example.com")

    @field_validator("pin")
    @classmethod
    def _check_pin(cls, value: str) -> str:
        return _check_pattern(value, config.PIN_CODE_PATTERN, "Pin must be 6 digits, not starting with 0")


class LawyerUpdate(LawyerCreate):
    """Editing an advocate; cases that already list them keep the name they were saved with."""


class LawyerRead(ReadModel):
    id: str
    name: str
    aor_code: str = ""
    mobile: str = ""
    email: str = ""
    address: str = ""
    state: str = ""
    pin: str = ""
    voice: str = ""  # Live Voice preset for the AI advocate; empty: the default voice
    has_photo: bool = False  # shown for the AI advocate while it speaks for them in a hearing
    created_at: str | None = None
    updated_at: str | None = None
