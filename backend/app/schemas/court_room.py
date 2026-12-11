"""Court Room: a judge's hearings today, and the advocates' join page."""

from __future__ import annotations

import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app import config
from app.schemas.chat import RetrievalSettingsRead, RetrievalUsed
from app.schemas.common import ReadModel
from app.schemas.roster import HearingRead

Side = Literal["bench", "petitioner", "respondent"]


class CourtRoomToday(ReadModel):
    date: str = Field(description="Today in court time (YYYY-MM-DD)")
    judge_names: list[str] = Field(description="The Master -> Judges entries with your email; empty if none")
    hearings: list[HearingRead] = Field(description="Today's hearings where you are the Lead Judge, by time")


class Attendee(ReadModel):
    name: str
    side: Side
    joined_at: str


class CourtRoomHearing(ReadModel):
    """One hearing as the Lead Judge sees it in court."""

    hearing: HearingRead
    case_name: str = ""
    petitioners: str = ""
    respondents: str = ""
    key_issues: list[str] = Field(default_factory=list)
    case_description: str = ""
    petitioner_advocates: list[str] = Field(description="Active ones on the case now")
    respondent_advocates: list[str] = Field(description="Active ones on the case now")
    join_token: str = Field(description="For the join link: /join/<token>")
    ended_at: str | None = None
    record_filename: str | None = None
    my_judge_ids: list[str] = Field(description="The bench judges who are you (their Master -> Judges email is yours)")
    attendance: list[Attendee] = Field(description="Advocates who have joined, in the order they joined")
    live_dictation_model_label: str | None = Field(
        default=None, description="The enabled Live Transcribe model (Dictate with it, charged to the Lead Judge)"
    )
    retrieval: RetrievalSettingsRead = Field(
        default_factory=RetrievalSettingsRead,
        description="Retrieval settings for the hearing's AI (set by the Lead Judge; used for everyone's questions)",
    )


class Participant(ReadModel):
    """Who the signed-in account is in this hearing: a judge on the bench or an advocate."""

    name: str
    side: Side


class JoinInfo(ReadModel):
    """The hearing page for its bench and advocates (signed in; recognised by email)."""

    case_no: str
    case_name: str = ""
    court: str = ""
    court_no: str
    hearing_date: str
    start_time: str
    case_id: str | None = None
    bench: list[str] = Field(description="The judges on the bench, Lead Judge first")
    lead_judge: str = ""
    petitioner_advocates: list[str]
    respondent_advocates: list[str]
    joined: list[str] = Field(description="Names already joined")
    ended_at: str | None = None
    me: Participant = Field(description="You, as recognised by your sign-in email")
    live_dictation_model_label: str | None = Field(
        default=None, description="The enabled Live Transcribe model (Dictate with it, charged to the Lead Judge)"
    )


class CourtSource(ReadModel):
    citation_number: int
    category: str
    filename: str


class CourtMessage(ReadModel):
    """One turn of the hearing's conversation: someone's question and the AI's answer."""

    id: str
    author_name: str
    author_side: Side
    question: str
    status: Literal["answering", "answered", "failed"]
    answer: str = ""
    error: str = ""
    model_label: str = ""
    sources: list[CourtSource] = Field(default_factory=list)
    retrieval: RetrievalUsed | None = Field(default=None, description="The retrieval settings the answer used")
    warnings: list[str] = Field(default_factory=list, description="e.g. ranking failed, documents with no summary")
    created_at: str
    answered_at: str | None = None


class CourtArgument(ReadModel):
    """One argument or observation recorded in the hearing (dictated or typed)."""

    id: str
    author_name: str
    author_side: Side
    text: str
    created_at: str
    has_audio: bool = Field(default=False, description="A recording was saved with it (dictated)")


class CourtArguments(ReadModel):
    items: list[CourtArgument] = Field(description="Oldest first")
    ended_at: str | None = Field(default=None, description="When the Lead Judge ended the hearing")
    record_filename: str | None = Field(
        default=None, description="The merged record in the case's Court Proceedings folder, made at the end"
    )


class CourtArgumentCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    text: str = Field(min_length=1, max_length=config.ARGUMENT_MAX_CHARS)


class CourtMessageCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    question: str = Field(min_length=1, max_length=config.COURT_QUESTION_MAX_CHARS)
