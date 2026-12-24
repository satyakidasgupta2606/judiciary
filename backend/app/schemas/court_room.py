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
# Who made an entry in the hearing's record: a witness answers in a cross-examination.
ArgumentSide = Literal["bench", "petitioner", "respondent", "witness"]
ArgumentKind = Literal["argument", "cross_question", "cross_answer"]


class CourtRoomToday(ReadModel):
    date: str = Field(description="Today in court time (YYYY-MM-DD)")
    judge_names: list[str] = Field(description="The Master -> Judges entries with your email; empty if none")
    hearings: list[HearingRead] = Field(description="Today's hearings where you are the Lead Judge, by time")


class CourtRoomPrevious(ReadModel):
    judge_names: list[str] = Field(description="The Master -> Judges entries with your email; empty if none")
    hearings: list[HearingRead] = Field(
        description="Earlier hearings where you are the Lead Judge that you have not ended, latest first"
    )


class Attendee(ReadModel):
    name: str
    side: Side
    joined_at: str


class FloorCreate(BaseModel):
    """The Lead Judge calls on an advocate (clicking their name): their own page highlights it."""

    name: str | None = Field(
        default=None, max_length=200, description="The advocate called on; None: nobody (the call is over)"
    )
    time_limit_minutes: int | None = Field(
        default=None,
        ge=1,
        le=config.FLOOR_TIME_LIMIT_MAX_MINUTES,
        description="How long they have, from now; None: no limit",
    )
    add_minutes: int | None = Field(
        default=None,
        ge=1,
        le=config.FLOOR_TIME_LIMIT_MAX_MINUTES,
        description="More time for the advocate already called on (keeps the call; ignores time_limit_minutes)",
    )


class Floor(ReadModel):
    name: str = Field(description="The advocate the bench has called on")
    side: Side
    called_at: str
    time_limit_minutes: int | None = Field(default=None, description="The time given in all (None: no limit)")
    ends_at: str | None = Field(default=None, description="When their time is up (UTC); None: no limit")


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
    floor: Floor | None = Field(default=None, description="The advocate the Lead Judge has called on")
    live_dictation_model_label: str | None = Field(
        default=None, description="The enabled Live Transcribe model (Dictate with it, charged to the Lead Judge)"
    )
    live_voice_model_label: str | None = Field(
        default=None, description="The enabled Live Voice model: the AI advocate's words are read aloud with it"
    )
    advocate_photos: dict[str, str] = Field(
        default_factory=dict,
        description="Advocates with a photo (Master -> Advocates): name -> id for GET /join/{token}/photos/{id}",
    )
    judge_photos: dict[str, str] = Field(
        default_factory=dict,
        description="Judges of the bench with a photo (Master -> Judges): name -> id for "
        "GET /join/{token}/judge-photos/{id}",
    )
    cross_exam: CrossExamRead | None = Field(
        default=None, description="The running (or latest) cross-examination of a witness, if any"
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
    # Case Details (the parties, key issues and description), as the Lead Judge sees them.
    petitioners: str = ""
    respondents: str = ""
    key_issues: list[str] = Field(default_factory=list)
    case_description: str = ""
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
    attendance: list[Attendee] = Field(default_factory=list, description="Who joined, and when")
    floor: Floor | None = Field(default=None, description="The advocate the Lead Judge has called on")
    ended_at: str | None = None
    me: Participant = Field(description="You, as recognised by your sign-in email")
    live_dictation_model_label: str | None = Field(
        default=None, description="The enabled Live Transcribe model (Dictate with it, charged to the Lead Judge)"
    )
    live_voice_model_label: str | None = Field(
        default=None, description="The enabled Live Voice model: the AI advocate's words are read aloud with it"
    )
    advocate_photos: dict[str, str] = Field(
        default_factory=dict,
        description="Advocates with a photo (Master -> Advocates): name -> id for GET /join/{token}/photos/{id}",
    )
    judge_photos: dict[str, str] = Field(
        default_factory=dict,
        description="Judges of the bench with a photo (Master -> Judges): name -> id for "
        "GET /join/{token}/judge-photos/{id}",
    )
    cross_exam: CrossExamRead | None = Field(
        default=None, description="The running (or latest) cross-examination of a witness, if any"
    )
    retrieval: RetrievalSettingsRead = Field(
        default_factory=RetrievalSettingsRead,
        description="Your Retrieval settings: the AI answers your questions with them",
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
    """One argument or observation recorded in the hearing (dictated, typed, or made by the AI
    for the person who pressed AI)."""

    id: str
    author_name: str
    author_side: ArgumentSide
    text: str
    created_at: str
    kind: ArgumentKind = Field(
        default="argument",
        description="argument (or order part); cross_question / cross_answer: a cross-examination's turns",
    )
    exam_id: str | None = Field(default=None, description="The cross-examination a question or answer is in")
    witness_name: str | None = Field(default=None, description="The witness cross-examined (cross-examination turns)")
    has_audio: bool = Field(default=False, description="A recording was saved with it (dictated)")
    is_ai: bool = Field(default=False, description="Made by the AI on this person's behalf (the AI button)")
    status: Literal["arguing", "made", "failed"] = Field(
        default="made", description="arguing: the AI is still writing it; failed: see error"
    )
    model_label: str | None = Field(default=None, description="The model that argued (AI arguments)")
    error: str | None = None
    sources: list[CourtSource] = Field(default=[], description="The documents an AI argument cites, by number")
    has_prompt: bool = Field(
        default=False, description="Its prompt and passages were kept (AI arguments made since Dec 15, 2026)"
    )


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


class BenchTurn(ReadModel):
    """Who is replying to a question now (one at a time); others wait until it ends."""

    name: str
    started_at: str
    ends_at: str = Field(description="When the turn ends by itself if no reply is sent")


class BenchItem(ReadModel):
    """A question or comment from the bench (kind "question"), or an advocate's reply to one.
    pane: "human" for a judge's own words, "ai" for the AI judge's."""

    id: str
    kind: Literal["question", "reply"]
    pane: Literal["human", "ai"]
    author_name: str
    author_side: Side
    text: str
    created_at: str
    is_ai: bool = False
    model_label: str | None = None
    status: Literal["writing", "made", "failed"] = "made"
    error: str | None = None
    sources: list[CourtSource] = Field(default_factory=list)
    to_name: str | None = Field(default=None, description="A question for one advocate; None: for all counsel")
    question_id: str | None = Field(default=None, description="The question a reply answers")
    replying: BenchTurn | None = Field(default=None, description="A question's reply turn, while someone holds it")
    has_prompt: bool = Field(default=False, description="The AI judge's prompt and passages were kept")


class BenchThread(ReadModel):
    items: list[BenchItem]
    ended_at: str | None = None


class BenchQuestionCreate(BaseModel):
    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    text: str = Field(min_length=1, max_length=config.BENCH_TEXT_MAX_CHARS)
    to_name: str | None = Field(default=None, max_length=200, description="An advocate; None: all counsel")


class BenchAiQuestionCreate(BaseModel):
    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    model_id: str = Field(min_length=1, description="The chat model the AI judge uses")
    thinking_level: str | None = Field(
        default=None,
        max_length=config.THINKING_LEVEL_MAX_CHARS,
        description="One of the model's thinking levels (Thinking ▾); omitted or unknown: the model's default",
    )
    to_name: str | None = Field(default=None, max_length=200, description="An advocate; None: all counsel")


class BenchAiReplyCreate(BaseModel):
    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    model_id: str = Field(min_length=1, description="The chat model that answers for you")
    thinking_level: str | None = Field(
        default=None,
        max_length=config.THINKING_LEVEL_MAX_CHARS,
        description="One of the model's thinking levels (Thinking ▾); omitted or unknown: the model's default",
    )


class BenchReplyCreate(BaseModel):
    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    text: str = Field(min_length=1, max_length=config.BENCH_TEXT_MAX_CHARS)


class SpeakingUpdate(BaseModel):
    text: str = Field(max_length=config.ARGUMENT_MAX_CHARS, description="Your words so far; empty: you stopped")


class AiDraftCreate(BaseModel):
    model_id: str = Field(min_length=1, description="The chat model that drafts")


class AiDraft(ReadModel):
    """Text the AI drafted for you to check and edit before you send or save it."""

    text: str
    model_label: str
    sources: list[CourtSource] = Field(default_factory=list)


class CourtAiArgumentCreate(BaseModel):
    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    model_id: str = Field(min_length=1, description="The chat model that argues (an enabled chat model)")
    thinking_level: str | None = Field(
        default=None,
        max_length=config.THINKING_LEVEL_MAX_CHARS,
        description="One of the model's thinking levels (Thinking ▾); omitted or unknown: the model's default",
    )


class CourtMessageCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: uuid.UUID = Field(description="Made by the sender's browser; sending again with it changes nothing")
    question: str = Field(min_length=1, max_length=config.COURT_QUESTION_MAX_CHARS)


class RtcIceServer(ReadModel):
    urls: list[str]
    username: str | None = None
    credential: str | None = None


class RtcConfig(ReadModel):
    """How browsers find a route to each other for live audio/video (STUN, and TURN if set)."""

    ice_servers: list[RtcIceServer]
    max_peers: int


class RtcPeerCreate(BaseModel):
    """Going on audio/video from one open hearing page (its peer id, also on its push stream)."""

    peer_id: str = Field(pattern=config.RTC_PEER_ID_PATTERN)
    mic: bool = True
    cam: bool = True


class RtcPeerUpdate(BaseModel):
    mic: bool
    cam: bool


class RtcPeer(ReadModel):
    peer_id: str
    name: str
    side: Literal["bench", "petitioner", "respondent"]
    mic: bool
    cam: bool


class RtcPeers(ReadModel):
    peers: list[RtcPeer] = Field(description="The others already on audio/video: connect to each")


class RtcSignal(BaseModel):
    """An offer or answer (description) or a network candidate, from one page to another."""

    from_peer: str = Field(pattern=config.RTC_PEER_ID_PATTERN)
    to_peer: str = Field(pattern=config.RTC_PEER_ID_PATTERN)
    description: dict[str, str] | None = None
    candidate: dict[str, str | int | None] | None = None


class AiBriefUpdate(BaseModel):
    """An advocate's points for their AI advocate: what to argue, stress, correct or answer."""

    text: str = Field(max_length=config.AI_BRIEF_MAX_CHARS)


class AiBriefRead(ReadModel):
    text: str = ""
    updated_at: str | None = None


class HumanPointsUpdate(BaseModel):
    """An advocate's own notes for their next turn: only they see them."""

    text: str = Field(max_length=config.HUMAN_POINTS_MAX_CHARS)


class HumanPointsReview(BaseModel):
    """Have the AI review your latest argument and add to (or tweak) your notes."""

    model_id: str = Field(min_length=1, description="The chat model that reviews")
    thinking_level: str | None = Field(default=None, max_length=config.THINKING_LEVEL_MAX_CHARS)


class HumanPointsRead(ReadModel):
    text: str = ""
    updated_at: str | None = None
    reviewed_at: str | None = Field(default=None, description="When the AI last reviewed and updated them")
    previous_text: str | None = Field(default=None, description="Before the AI's last update: to undo it")
    model_label: str | None = Field(default=None, description="The model of the AI's last update")
    has_review_prompt: bool = Field(
        default=False, description="The AI's last review kept its prompt and passages (Prompt and Passages)"
    )


# ---- Court Room -> Cross Exam ---------------------------------------------------------------


class CrossExamStart(BaseModel):
    witness_id: str = Field(
        min_length=1, max_length=64, description="From the case's witnesses (Court Room -> Witness)"
    )
    examiner_name: str = Field(
        min_length=1, max_length=config.LAWYER_NAME_MAX_CHARS, description="The advocate who cross-examines"
    )


class CrossExamRead(ReadModel):
    """The hearing's cross-examination: running (no ended_at) or the latest one."""

    id: str
    witness_id: str
    witness_name: str
    examiner_name: str
    examiner_side: Side
    started_at: str
    ended_at: str | None = None
    witness_link_token: str | None = Field(
        default=None, description="For the Lead Judge only: the witness's link is /witness/{this}"
    )


class WitnessView(ReadModel):
    """What the witness's page shows (opened from the link, no sign-in)."""

    case_no: str
    court: str = ""
    court_no: str = ""
    witness_name: str
    examiner_name: str
    examiner_side: Side
    is_running: bool = Field(description="False once the Lead Judge ends the cross-examination or the hearing")
    items: list[CourtArgument] = Field(description="The questions and answers so far, oldest first")


class WitnessAnswerCreate(BaseModel):
    id: uuid.UUID = Field(description="Made by the witness's browser; sending again with it changes nothing")
    text: str = Field(min_length=1, max_length=config.ARGUMENT_MAX_CHARS)
