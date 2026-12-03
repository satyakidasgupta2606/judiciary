from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field

from app import config
from app.schemas.common import ReadModel


class StateCreate(BaseModel):
    """Master -> States: a state or union territory offered for an advocate's address."""

    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(min_length=1, max_length=config.STATE_NAME_MAX_CHARS)


class StateRead(ReadModel):
    id: str
    name: str
