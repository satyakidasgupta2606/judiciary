"""Court Room: the Lead Judge's hearings today, and the hearing page for its bench and advocates.

The hearing page (`/join/<token>`) needs sign-in, but not the app's allowlist: an account is let
in only if its email is a bench judge's (Master -> Judges) or an advocate's on the case (Master
-> Advocates, and active on the case). There it can join, read every case document, and take
part in the hearing's conversation with the AI, which answers each message from the case's
documents and remembers every earlier turn. AI usage is charged to the Lead Judge.
"""

from __future__ import annotations

import contextlib
import datetime as dt
import logging
import re
import secrets
import time
from collections.abc import AsyncIterator, Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from langchain_core.messages import AIMessage, AIMessageChunk, BaseMessage, HumanMessage
from langchain_core.messages.utils import count_tokens_approximately
from langchain_core.prompts import ChatPromptTemplate
from langchain_core.runnables import Runnable, RunnableConfig

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.domain.hearing_dates import format_hearing_date
from app.domain.paths import build_case_prefix, build_safe_segment
from app.domain.vocabulary import build_case_vocabulary
from app.infra.container import Services
from app.llm.errors import reporting_model_errors
from app.llm.models import ModelSpec
from app.llm.output import get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import (
    COURT_ARGUE_DUTIES,
    COURT_ARGUE_PROMPT,
    COURT_ARGUE_SYSTEM_PROMPT,
    COURT_CHAT_PROMPT,
    COURT_SYSTEM_PROMPT,
)
from app.rag.context import build_sources, format_sources, select_hits
from app.repositories.base import get_utc_now
from app.repositories.cases import CaseRepository
from app.repositories.judges import JudgeRepository
from app.repositories.lawyers import LawyerRepository
from app.repositories.models import ModelRepository
from app.repositories.roster import RosterRepository
from app.schemas.chat import RetrievalSettingsCreate, RetrievalSettingsRead, TurnPassagesRead, TurnPromptRead
from app.schemas.court_room import (
    AiBriefRead,
    AiBriefUpdate,
    Attendee,
    CourtAiArgumentCreate,
    CourtArgument,
    CourtArgumentCreate,
    CourtArguments,
    CourtMessage,
    CourtMessageCreate,
    CourtRoomHearing,
    CourtRoomPrevious,
    CourtRoomToday,
    CrossExamRead,
    Floor,
    FloorCreate,
    JoinInfo,
    Participant,
)
from app.schemas.documents import ChunkingCreate, DocumentRead, FolderRead
from app.services.advocate_voice import VoiceReader
from app.services.answer_material import check_summaries, gather_answer_material
from app.services.billing import BillingService
from app.services.cases import format_case_block
from app.services.chat import build_passages_record, build_prompt_record
from app.services.documents import DocumentService
from app.services.hearing_events import hearing_hub
from app.services.judges import JudgeService
from app.services.lawyers import LawyerService, build_lawyer_id
from app.services.models import ModelService
from app.services.roster import to_hearing_read

logger = logging.getLogger(__name__)

SIDE_TITLES: dict[str, str] = {
    "bench": "Bench",
    "petitioner": "Petitioner",
    "respondent": "Respondent",
    "witness": "Witness",
}
SIDE_LABELS: dict[str, str] = {
    "bench": "of the bench",
    "petitioner": "advocate for the petitioner",
    "respondent": "advocate for the respondent",
    "witness": "witness",
}


def get_court_today() -> dt.date:
    """Today in court time (India Standard Time), whatever the server's own zone."""
    offset = dt.timedelta(minutes=config.COURT_UTC_OFFSET_MINUTES)
    return (dt.datetime.now(dt.UTC) + offset).date()


def _leads(record: dict[str, Any]) -> set[str]:
    return {judge["id"] for judge in record.get("judges") or [] if judge.get("is_lead")}


def _bench_names(record: dict[str, Any]) -> list[str]:
    """The judges' names, Lead Judge first (as stored)."""
    return [str(judge.get("name", "")) for judge in record.get("judges") or []]


def _not_found() -> AppError:
    return AppError(404, "hearing_not_found", "Not one of your hearings today as Lead Judge.")


def to_court_message(record: dict[str, Any]) -> CourtMessage:
    return CourtMessage.model_validate(record)


def publish_message(hearing_id: str, record: dict[str, Any]) -> None:
    hearing_hub.publish(hearing_id, {"type": "message", "message": to_court_message(record).model_dump()})


def publish_attendance(hearing_id: str, attendance: list[dict[str, Any]]) -> None:
    attendees = [Attendee.model_validate(item).model_dump() for item in attendance]
    hearing_hub.publish(hearing_id, {"type": "attendance", "attendance": attendees})


def build_history(messages: list[dict[str, Any]]) -> list[BaseMessage]:
    """Every answered turn so far, oldest first, each question with who asked it: the AI
    remembers the whole hearing (no trimming)."""
    history: list[BaseMessage] = []
    for message in messages:
        if message.get("status") == "answered":
            history += [HumanMessage(_ask_line(message)), AIMessage(str(message.get("answer", "")))]
    return history


def _ask_line(message: dict[str, Any]) -> str:
    who = f"{message.get('author_name', '')} ({SIDE_LABELS.get(str(message.get('author_side')), '')})"
    return f"{who}: {message.get('question', '')}"


def _court_time(iso: str, *, with_seconds: bool = False) -> str:
    """'10:42' (or '10:42:07') in court time (IST) for a stored UTC timestamp."""
    moment = dt.datetime.fromisoformat(iso.replace("Z", "+00:00"))
    shown = moment + dt.timedelta(minutes=config.COURT_UTC_OFFSET_MINUTES)
    return shown.strftime("%H:%M:%S" if with_seconds else "%H:%M")


def build_argument_path(
    record: dict[str, Any], case: dict[str, Any], me: Participant, said_at: str, argument_id: str
) -> str:
    """Where one argument's files go (without extension): under the case, the hearing's date
    and time, and the judge or advocate, named by the time it was said (IST)."""
    hearing = build_safe_segment(
        f"{case.get('case_number', '')} {record.get('hearing_date', '')} "
        f"{str(record.get('start_time', '')).replace(':', '.')} Court {record.get('court_no', '')}"
    )
    speaker = build_safe_segment(f"{me.name} ({SIDE_TITLES[me.side]})")
    said = _court_time(said_at, with_seconds=True).replace(":", ".")
    prefix = build_case_prefix(case["court"], case["id"])
    return f"{prefix}/{config.COURT_ROOM_STORAGE_FOLDER}/{hearing}/{speaker}/{said} {argument_id[:8]}"


def build_record_label(record: dict[str, Any]) -> str:
    """The record's file name (without .txt): one per hearing, e.g.
    'Court Room arguments 2026-12-05 10.30 Court 1'."""
    start = str(record.get("start_time", "")).replace(":", ".")
    return f"Court Room arguments {record.get('hearing_date', '')} {start} Court {record.get('court_no', '')}".strip()


def get_bench_names(record: dict[str, Any]) -> list[str]:
    return [str(judge.get("name", "")).strip() for judge in record.get("judges") or [] if judge.get("name")]


def render_record(
    record: dict[str, Any],
    case: dict[str, Any],
    arguments: list[dict[str, Any]],
    bench_items: list[dict[str, Any]] | None = None,
) -> str:
    """The hearing as a court-proceedings text: a heading; the advocates' arguments, each with
    its time (IST), who made it and what was said; the bench's questions with their replies;
    and the order (what the judges saved in Order)."""
    bench = ", ".join(get_bench_names(record))
    # "Dated:" and "Judges:" (last, before the blank line) are the labels the court-proceedings
    # reader looks for, so the record's judges and date are found again if it is re-embedded.
    lead = next((str(judge.get("name", "")) for judge in record.get("judges") or [] if judge.get("is_lead")), "")
    lines = [
        "COURT PROCEEDINGS: ARGUMENTS RECORDED IN COURT ROOM",
        f"Case: {case.get('case_number', record.get('case_no', ''))}"
        + (f" ({case['case_name']})" if case.get("case_name") else ""),
        " · ".join(
            part
            for part in (
                str(record.get("court", "")),
                f"Court No {record.get('court_no', '')}",
                str(record.get("start_time", "")),
            )
            if part.strip()
        ),
        *([f"Presiding: {lead}"] if lead else []),
        f"Dated: {format_hearing_date(str(record.get('hearing_date', '')))}",
        f"Judges: {bench}",
        "",
    ]
    made = [argument for argument in arguments if argument.get("status", "made") == "made"]
    cross = [argument for argument in made if argument.get("exam_id")]
    made = [argument for argument in made if not argument.get("exam_id")]
    orders = [argument for argument in made if argument.get("author_side") == "bench"]
    pleas = [argument for argument in made if argument.get("author_side") != "bench"]

    def entry(item: dict[str, Any], prefix: str = "") -> list[str]:
        who = f"{item.get('author_name', '')} ({SIDE_LABELS.get(str(item.get('author_side')), '')})"
        if item.get("is_ai"):
            who += f" [made by AI: {item.get('model_label') or 'AI'}]"
        return [f"{prefix}[{_court_time(str(item['created_at']))}] {who}:", str(item.get("text", "")), ""]

    if pleas:
        lines += ["ARGUMENTS", ""]
        for argument in pleas:
            lines += entry(argument)
    exams: dict[str, list[dict[str, Any]]] = {}
    for turn in cross:  # oldest first, as the arguments are
        exams.setdefault(str(turn["exam_id"]), []).append(turn)
    for turns in exams.values():
        lines += [f"CROSS-EXAMINATION OF {str(turns[0].get('witness_name') or 'THE WITNESS').upper()}", ""]
        for turn in turns:
            lines += entry(turn, prefix="Q. " if turn.get("kind") == "cross_question" else "A. ")
    questions = [
        item for item in bench_items or [] if item.get("kind") == "question" and item.get("status", "made") == "made"
    ]
    if questions:
        lines += ["QUESTIONS FROM THE BENCH", ""]
        for question in questions:
            to = f"to {question['to_name']}" if question.get("to_name") else "to all counsel"
            window = "AI judge" if question.get("pane") == "ai" else "judge"
            lines += [entry(question)[0], f"({window}, {to}) {question.get('text', '')}", ""]
            for reply in bench_items or []:
                if reply.get("kind") == "reply" and reply.get("question_id") == question.get("id"):
                    lines += entry(reply, prefix="  Reply ")
    if orders:
        lines += ["ORDER", ""]
        for order in orders:
            lines += entry(order)
    return "\n".join(lines).rstrip() + "\n"


def add_minutes_to(iso_time: str, minutes: int) -> str:
    """An ISO UTC time (as get_utc_now writes it) plus `minutes`, in the same form."""
    moment = dt.datetime.fromisoformat(iso_time.replace("Z", "+00:00")) + dt.timedelta(minutes=minutes)
    return moment.astimezone(dt.UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def extend_floor(floor: dict[str, Any], minutes: int) -> dict[str, Any]:
    """More time for the advocate called on: added to what is left (or, once their time is up,
    to now); with no limit yet, a limit of `minutes` from now."""
    now = get_utc_now()
    ends_at = floor.get("ends_at")
    start = max(str(ends_at), now) if ends_at else now  # ISO UTC strings compare in time order
    total = int(floor.get("time_limit_minutes") or 0) + minutes
    return {"time_limit_minutes": total, "ends_at": add_minutes_to(start, minutes)}


# (join token, user id) -> (valid until, hearing id, participant): see CourtRoomService.speaking.
_SPEAKER_CHECKS: dict[tuple[str, str], tuple[float, str, Participant]] = {}


@dataclass(frozen=True)
class Generated:
    """What the AI wrote for the hearing, with what it was given (kept for Prompt and Passage)."""

    text: str
    model_label: str
    sources: list[dict[str, Any]]
    prompt: dict[str, Any]
    passages: dict[str, Any]


def format_bench_transcript(
    items: list[dict[str, Any]], max_chars: int = config.AI_ARGUMENT_TRANSCRIPT_MAX_CHARS
) -> str:
    """The bench's questions and the advocates' replies, oldest first (latest kept when long),
    to add to the arguments the AI reads; empty when there are none."""
    made = [item for item in items if item.get("status", "made") == "made" and str(item.get("text", "")).strip()]
    if not made:
        return ""
    blocks: list[str] = []
    for item in made:
        who = f"{item.get('author_name', '')} ({SIDE_LABELS.get(str(item.get('author_side')), '')})"
        if item.get("is_ai"):
            who += " [AI]"
        if item.get("kind") == "question":
            to = f" to {item['to_name']}" if item.get("to_name") else " to all counsel"
            label = f"Question from the bench{to}, by {who}"
        else:
            label = f"Reply by {who}"
        blocks.append(f"{label}:\n{item.get('text', '')}")
    text = "\n\n".join(blocks)[-max_chars:]
    return f"\n\nQUESTIONS FROM THE BENCH AND REPLIES (oldest first):\n{text}"


def to_cross_exam_read(exam: dict[str, Any] | None, *, is_lead: bool = False) -> CrossExamRead | None:
    """A hearing's cross-examination for its pages; the witness's link only for the Lead Judge."""
    if not exam:
        return None
    link = exam.get("witness_link_token") if is_lead else None
    return CrossExamRead.model_validate({**exam, "witness_link_token": link})


def to_court_argument(item: dict[str, Any]) -> CourtArgument:
    return CourtArgument.model_validate({**item, "has_audio": bool(item.get("audio_path"))})


def build_transcript(arguments: list[dict[str, Any]], max_chars: int) -> str:
    """The arguments made so far, oldest first, as 'Name (side): text' blocks; the latest
    ones only when they don't all fit."""
    blocks = [
        f"{item.get('author_name', '')} ({SIDE_LABELS.get(str(item.get('author_side')), '')})"
        + (" [made by AI]" if item.get("is_ai") else "")
        + f":\n{item.get('text', '')}"
        for item in arguments
        if item.get("status", "made") == "made" and str(item.get("text", "")).strip()
    ]
    kept: list[str] = []
    size = 0
    for block in reversed(blocks):
        if kept and size + len(block) > max_chars:
            break
        kept.append(block[-max_chars:])
        size += len(block)
    if not kept:
        return "Nothing has been argued yet: open the arguments."
    earlier = len(blocks) - len(kept)
    note = [f"({earlier} earlier arguments left out.)"] if earlier else []
    return "\n\n".join(note + list(reversed(kept)))


_CITATIONS = re.compile(r"\s*\[\d+(?:\s*[,–-]\s*\d+)*\]")
_FIRST_SENTENCE = re.compile(r"^(.+?[.?!])(?:\s|$)", re.DOTALL)
OPPOSING_SIDE = {"petitioner": "respondent", "respondent": "petitioner"}


def pick_thinking_level(spec: ModelSpec, name: str | None) -> str | None:
    """The model's own name for the thinking level chosen under Thinking ▾ (None: the model's
    default, also for a level this model doesn't have or a model that doesn't think)."""
    wanted = (name or "").strip().lower()
    if not wanted or not spec.is_reasoning_model:
        return None
    return next((level for level, _ in spec.thinking_levels if level.lower() == wanted), None)


def hide_brief(saved: dict[str, Any], is_author: bool) -> dict[str, Any]:
    """A saved prompt without its "brief" key; for anyone but the advocate who wrote the brief
    (the Lead Judge), with the brief's text replaced by a note: it is private to them."""
    brief = str(saved.get("brief") or "")
    prompt = {key: value for key, value in saved.items() if key != "brief"}
    if is_author or not brief:
        return prompt
    messages = [
        {**message, "content": str(message.get("content", "")).replace(brief, config.AI_BRIEF_HIDDEN)}
        for message in prompt.get("messages", [])
    ]
    return {**prompt, "messages": messages}


def build_own_points(arguments: list[dict[str, Any]], side: str, max_chars: int) -> str:
    """What `side` has already submitted, briefly: for each of its earlier arguments, the first
    sentence of each paragraph (without citation numbers), so the AI doesn't make them again.
    The latest ones only, when they don't all fit."""
    blocks: list[str] = []
    made = [item for item in arguments if item.get("status", "made") == "made" and item.get("author_side") == side]
    for number, item in enumerate(made, start=1):
        paragraphs = [part.strip() for part in str(item.get("text", "")).split("\n") if part.strip()]
        firsts = []
        for paragraph in paragraphs:
            clean = _CITATIONS.sub("", paragraph)
            match = _FIRST_SENTENCE.match(clean)
            firsts.append((match.group(1) if match else clean)[: config.AI_ARGUMENT_OWN_POINT_MAX_CHARS])
        who = str(item.get("author_name", ""))
        blocks.append(f"Submission {number} ({who}):\n" + "\n".join(f"- {first}" for first in firsts))
    kept: list[str] = []
    size = 0
    for block in reversed(blocks):
        if kept and size + len(block) > max_chars:
            break
        kept.append(block[:max_chars])
        size += len(block)
    return "\n\n".join(reversed(kept)) if kept else "Nothing yet: this is your side's first submission."


def build_argue_query(case: dict[str, Any] | None, side: str, arguments: list[dict[str, Any]], max_chars: int) -> str:
    """What to search the case's documents for: the case, the side, and above all the other
    side's latest argument (what must be answered now), so each submission finds new passages
    instead of the ones its side already used; the latest arguments when the other side hasn't
    argued yet."""
    made = [item for item in arguments if item.get("status", "made") == "made" and str(item.get("text", "")).strip()]
    opposing = [item for item in made if item.get("author_side") == OPPOSING_SIDE.get(side)]
    focus = str(opposing[-1].get("text", "")) if opposing else " ".join(str(item.get("text", "")) for item in made)
    latest = _CITATIONS.sub("", focus)[-max_chars:]
    name = str((case or {}).get("case_name") or "")
    return f"{name} {SIDE_LABELS.get(side, side)} submissions. {latest}".strip()


def read_retrieval(record: dict[str, Any]) -> RetrievalSettingsRead:
    """A hearing's saved Retrieval settings; the defaults if none were set (or they no longer fit)."""
    try:
        return RetrievalSettingsRead.model_validate(record.get("retrieval") or {})
    except ValueError:
        return RetrievalSettingsRead()


def read_retrieval_for(record: dict[str, Any], user_id: str, saved: dict[str, Any] | None) -> RetrievalSettingsRead:
    """One person's settings: their own if saved; for the Lead Judge, else the settings saved on
    the hearing before each person had their own; else the defaults."""
    if saved is None and user_id == record.get("lead_user_id"):
        saved = record.get("retrieval")
    return read_retrieval({"retrieval": saved})


async def stream_with_live_text(
    chain: Runnable[dict[str, str], Any],
    inputs: dict[str, str],
    run_config: RunnableConfig,
    on_text: Callable[[str], None],
) -> AIMessageChunk:
    """Runs `chain` streaming, calling `on_text` with the text so far about every
    LIVE_AI_TEXT_SECONDS (and once more at the end); returns the whole reply, with its usage."""
    final: AIMessageChunk | None = None
    parts: list[str] = []
    last_sent = time.monotonic()
    chunks = chain.astream(inputs, config=run_config)
    try:
        async for chunk in chunks:
            final = chunk if final is None else final + chunk
            piece = get_message_text(chunk)
            if piece:
                parts.append(piece)
                if time.monotonic() - last_sent >= config.LIVE_AI_TEXT_SECONDS:
                    on_text("".join(parts))
                    last_sent = time.monotonic()
    finally:
        await chunks.aclose()  # type: ignore[attr-defined]  # a cancelled argument stops paying for tokens
    if final is None:
        raise AppError(502, "empty_answer", "The model returned nothing. Try again.")
    if parts:
        on_text("".join(parts))
    return final


class CourtRoomService:
    def __init__(self, services: Services) -> None:
        self.services = services
        self.roster = RosterRepository(services.db)
        self.judges = JudgeRepository(services.db)
        self.cases = CaseRepository(services.db)
        self.lawyers = LawyerRepository(services.db)

    # ---- the Lead Judge's Court Room (allowlisted) ------------------------------------

    async def _judges_with_email(self, email: str | None) -> list[dict[str, Any]]:
        email = (email or "").strip().lower()
        if not email:
            return []
        return [judge for judge in await self.judges.list_all() if str(judge.get("email") or "").lower() == email]

    async def today(self, email: str | None) -> CourtRoomToday:
        mine = await self._judges_with_email(email)
        ids = {judge["id"] for judge in mine}
        day = get_court_today()
        records = await self.roster.list_where("hearing_date", day.isoformat()) if ids else []
        hearings = [
            to_hearing_read(record)
            for record in records
            if record.get("status", "scheduled") == "scheduled" and _leads(record) & ids
        ]
        return CourtRoomToday(
            date=day.isoformat(), judge_names=[str(judge.get("name", "")) for judge in mine], hearings=hearings
        )

    async def previous(self, email: str | None) -> CourtRoomPrevious:
        """Earlier hearings where you are the Lead Judge and that you have not ended, latest
        first: you can still end them, which files their arguments in Court Proceedings."""
        mine = await self._judges_with_email(email)
        ids = {judge["id"] for judge in mine}
        records = await self.roster.list_before(get_court_today().isoformat()) if ids else []
        hearings = [
            to_hearing_read(record)
            for record in records
            if record.get("status", "scheduled") == "scheduled" and not record.get("ended_at") and _leads(record) & ids
        ]
        return CourtRoomPrevious(judge_names=[str(judge.get("name", "")) for judge in mine], hearings=hearings)

    async def _lead_record(self, hearing_id: str, user: User) -> dict[str, Any]:
        """A hearing of today or earlier where you are the Lead Judge (for ending it)."""
        record = await self.roster.get(hearing_id)
        ids = {judge["id"] for judge in await self._judges_with_email(user.email)}
        if (
            record is None
            or record.get("status", "scheduled") != "scheduled"
            or str(record.get("hearing_date", "")) > get_court_today().isoformat()
            or not _leads(record) & ids
        ):
            raise AppError(404, "hearing_not_found", "Not one of your hearings as Lead Judge.")
        return record

    async def _advocates_and_case(self, record: dict[str, Any]) -> tuple[list[str], list[str], dict[str, Any]]:
        """Each side's active advocates on the case now (or as copied, for a typed-in case), and the case."""
        case = await self.cases.get(record["case_id"]) if record.get("case_id") else None
        if case is None:
            return list(record.get("petitioner_advocates") or []), list(record.get("respondent_advocates") or []), {}

        def active(key: str) -> list[str]:
            return [str(lawyer["name"]) for lawyer in case.get(key) or [] if lawyer.get("is_active", True)]

        return active("petitioner_lawyers"), active("respondent_lawyers"), case

    async def hearing(self, hearing_id: str, user: User) -> CourtRoomHearing:
        """One of today's hearings, for its Lead Judge: the case, the bench and advocates, who
        has joined, and the join link's token (made the first time it is asked for). Opening it
        marks the Lead Judge present and records their account, which the conversation's AI
        usage is charged to."""
        record = await self.roster.get(hearing_id)
        ids = {judge["id"] for judge in await self._judges_with_email(user.email)}
        if (
            record is None
            or record.get("status", "scheduled") != "scheduled"
            or record.get("hearing_date") != get_court_today().isoformat()
            or not _leads(record) & ids
        ):
            raise _not_found()
        changes: dict[str, Any] = {}
        token = record.get("join_token")
        if not token:
            token = changes["join_token"] = secrets.token_urlsafe(config.JOIN_TOKEN_BYTES)
        if record.get("lead_user_id") != user.id:
            changes["lead_user_id"] = user.id
        # The Lead Judge is in court once they open the hearing here: mark them present.
        attendance = list(record.get("attendance") or [])
        for judge in record.get("judges") or []:
            name = str(judge.get("name", ""))
            is_present = any(item["name"] == name and item["side"] == "bench" for item in attendance)
            if judge["id"] in ids & _leads(record) and name and not is_present:
                attendance.append({"name": name, "side": "bench", "joined_at": get_utc_now()})
                changes["attendance"] = attendance
        if changes:
            await self.roster.save(hearing_id, changes)
            if "attendance" in changes:
                publish_attendance(hearing_id, changes["attendance"])
        petitioner_advocates, respondent_advocates, case = await self._advocates_and_case(record)
        return CourtRoomHearing(
            hearing=to_hearing_read(record),
            case_name=str(case.get("case_name", "")),
            petitioners=str(case.get("petitioners", "")),
            respondents=str(case.get("respondents", "")),
            key_issues=[str(issue) for issue in case.get("key_issues") or []],
            case_description=str(case.get("case_description", "")),
            petitioner_advocates=petitioner_advocates,
            respondent_advocates=respondent_advocates,
            join_token=token,
            ended_at=record.get("ended_at"),
            floor=record.get("floor"),
            record_filename=record.get("record_filename"),
            my_judge_ids=[judge["id"] for judge in record.get("judges") or [] if judge["id"] in ids],
            attendance=[Attendee(**attendee) for attendee in attendance],
            live_dictation_model_label=await self._live_model_label(),
            live_voice_model_label=await self._live_voice_label(),
            advocate_photos=await self._advocate_photos([*petitioner_advocates, *respondent_advocates]),
            judge_photos=await self._judge_photos(record),
            cross_exam=to_cross_exam_read(record.get("cross_exam"), is_lead=True),
            retrieval=await self._retrieval_for(record, user.id),
        )

    async def _retrieval_for(self, record: dict[str, Any], user_id: str) -> RetrievalSettingsRead:
        return read_retrieval_for(record, user_id, await self.roster.get_retrieval(record["id"], user_id))

    async def _save_retrieval(
        self, record: dict[str, Any], user_id: str, body: RetrievalSettingsCreate
    ) -> RetrievalSettingsRead:
        if body.rerank_model_id:
            await ModelService(self.services).get_rerank_spec(body.rerank_model_id)  # 422 if not a Rank model
        await self.roster.save_retrieval(record["id"], user_id, body.model_dump())
        return RetrievalSettingsRead.model_validate(body.model_dump())

    async def _live_model_label(self) -> str | None:
        spec = await ModelRepository(self.services.db).get_single_enabled_spec("live_transcribe")
        return spec.label if spec else None

    # ---- the hearing page (signed in; recognised by email) -----------------------------

    async def _open_hearing(self, token: str) -> dict[str, Any]:
        """The hearing a link belongs to; open only on its day and while still scheduled."""
        record = await self.roster.find_by_join_token(token)
        if record is None:
            raise AppError(404, "join_link_unknown", "This link isn't valid. Ask the court for the link.")
        if (
            record.get("status", "scheduled") != "scheduled"
            or record.get("hearing_date") != get_court_today().isoformat()
        ):
            raise AppError(410, "join_closed", "This link works only on the day of the hearing.")
        return record

    async def _identify(self, record: dict[str, Any], user: User) -> Participant:
        """The signed-in account as a judge on the bench or an advocate on the case, by email."""
        email = (user.email or "").lower()
        bench_ids = {judge["id"]: str(judge.get("name", "")) for judge in record.get("judges") or []}
        for judge in await self._judges_with_email(email):
            if judge["id"] in bench_ids:
                return Participant(name=bench_ids[judge["id"]], side="bench")
        petitioner_advocates, respondent_advocates, _ = await self._advocates_and_case(record)
        mine = {
            str(lawyer.get("name", ""))
            for lawyer in await self.lawyers.list_all()
            if str(lawyer.get("email") or "").lower() == email
        }
        for side, names in (("petitioner", petitioner_advocates), ("respondent", respondent_advocates)):
            for name in names:
                if name in mine:
                    return Participant(name=name, side=side)
        raise AppError(
            403,
            "not_on_hearing",
            f"{email} isn't the email of a judge on this bench or an advocate on this case. "
            "Ask the court to add it to your entry in Master -> Judges or Master -> Advocates.",
        )

    async def participant(self, token: str, user: User) -> tuple[dict[str, Any], Participant]:
        """The running hearing of `token`, and who `user` is in it (403 if not on it)."""
        return await self._participant(token, user)

    async def _advocate_photos(self, names: list[str]) -> dict[str, str]:
        """Of these advocates, those with a photo in Master -> Advocates: name -> its id."""
        with_photo = {str(lawyer["id"]) for lawyer in await self.lawyers.list_all() if lawyer.get("photo_path")}
        photos: dict[str, str] = {}
        for name in names:
            with contextlib.suppress(AppError):  # a name with no letters has no id
                lawyer_id = build_lawyer_id(name)
                if lawyer_id in with_photo:
                    photos[name] = lawyer_id
        return photos

    async def _judge_photos(self, record: dict[str, Any]) -> dict[str, str]:
        """Of the bench, the judges with a photo in Master -> Judges: name -> their id."""
        with_photo = {str(judge["id"]) for judge in await self.judges.list_all() if judge.get("photo_path")}
        return {
            str(judge.get("name", "")): str(judge["id"])
            for judge in record.get("judges") or []
            if str(judge.get("id")) in with_photo
        }

    async def judge_photo(self, token: str, user: User, judge_id: str) -> tuple[bytes, str]:
        """A judge's photo, for those on the hearing: only a judge of this bench."""
        record, _ = await self._participant(token, user)
        if judge_id not in (await self._judge_photos(record)).values():
            raise AppError(404, "photo_not_found", "No photo for that judge in this hearing.")
        return await JudgeService(self.judges).photo(self.services.blob_store, judge_id)

    async def advocate_photo(self, token: str, user: User, lawyer_id: str) -> tuple[bytes, str]:
        """An advocate's photo, for those on the hearing: only an advocate of this hearing."""
        record, _ = await self._participant(token, user)
        petitioners, respondents, _ = await self._advocates_and_case(record)
        if lawyer_id not in (await self._advocate_photos([*petitioners, *respondents])).values():
            raise AppError(404, "photo_not_found", "No photo for that advocate in this hearing.")
        return await LawyerService(self.lawyers).photo(self.services.blob_store, lawyer_id)

    async def _live_voice_label(self) -> str | None:
        spec = await ModelRepository(self.services.db).get_single_enabled_spec("live_voice")
        return spec.label if spec else None

    async def _participant(self, token: str, user: User) -> tuple[dict[str, Any], Participant]:
        record = await self._open_hearing(token)
        return record, await self._identify(record, user)

    async def join_info(self, token: str, user: User) -> JoinInfo:
        record, me = await self._participant(token, user)
        return await self._join_info(record, me, user.id)

    async def save_my_retrieval(self, token: str, user: User, body: RetrievalSettingsCreate) -> RetrievalSettingsRead:
        """A judge's or advocate's own Retrieval settings: the AI answers their questions with them."""
        record, _ = await self._participant(token, user)
        return await self._save_retrieval(record, user.id, body)

    async def _join_info(self, record: dict[str, Any], me: Participant, user_id: str) -> JoinInfo:
        petitioner_advocates, respondent_advocates, case = await self._advocates_and_case(record)
        lead = next((str(judge["name"]) for judge in record.get("judges") or [] if judge.get("is_lead")), "")
        return JoinInfo(
            case_no=str(record.get("case_no", "")),
            case_name=str(case.get("case_name", "")),
            petitioners=str(case.get("petitioners", "")),
            respondents=str(case.get("respondents", "")),
            key_issues=[str(issue) for issue in case.get("key_issues") or []],
            case_description=str(case.get("case_description", "")),
            court=str(record.get("court", "")),
            court_no=str(record.get("court_no", "")),
            hearing_date=str(record["hearing_date"]),
            start_time=str(record.get("start_time", "")),
            case_id=record.get("case_id"),
            bench=_bench_names(record),
            lead_judge=lead,
            petitioner_advocates=petitioner_advocates,
            respondent_advocates=respondent_advocates,
            joined=[str(attendee["name"]) for attendee in record.get("attendance") or []],
            attendance=[Attendee.model_validate(attendee) for attendee in record.get("attendance") or []],
            ended_at=record.get("ended_at"),
            floor=record.get("floor"),
            me=me,
            live_dictation_model_label=await self._live_model_label(),
            live_voice_model_label=await self._live_voice_label(),
            advocate_photos=await self._advocate_photos([*petitioner_advocates, *respondent_advocates]),
            judge_photos=await self._judge_photos(record),
            cross_exam=to_cross_exam_read(record.get("cross_exam"), is_lead=user_id == record.get("lead_user_id")),
            retrieval=await self._retrieval_for(record, user_id),
        )

    async def dictation_setup(self, token: str, user: User) -> tuple[str, list[str]]:
        """For live dictation by a judge or advocate while the hearing runs: the Lead Judge's
        account (it pays, as for the hearing's AI) and the names to spell right (the bench, the
        advocates and the parties)."""
        record, _ = await self._participant(token, user)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing; no more arguments are taken.")
        lead_user_id = record.get("lead_user_id")
        if not lead_user_id:
            raise AppError(
                409, "lead_not_in_court", "The Lead Judge must open this hearing in Court Room before dictating."
            )
        case = await self._case_for(record)
        return str(lead_user_id), build_case_vocabulary(case, get_bench_names(record))

    async def join(self, token: str, user: User) -> JoinInfo:
        """Marks the signed-in judge or advocate present (once; joining again changes nothing)."""
        record, me = await self._participant(token, user)
        attendance = list(record.get("attendance") or [])
        if not any(attendee["name"] == me.name and attendee["side"] == me.side for attendee in attendance):
            attendance.append({"name": me.name, "side": me.side, "joined_at": get_utc_now()})
            await self.roster.save(record["id"], {"attendance": attendance})
            publish_attendance(record["id"], attendance)
        return await self._join_info({**record, "attendance": attendance}, me, user.id)

    # ---- the case's documents, for everyone on the hearing ------------------------------

    async def _documents(self, token: str, user: User) -> DocumentService:
        record, _ = await self._participant(token, user)
        case_id = str(record.get("case_id") or "")
        case = await self.cases.get(case_id) if case_id else None
        if case is None:
            raise AppError(404, "case_not_found", "This hearing isn't linked to a saved case, so it has no documents.")
        context = CaseContext(
            id=case_id,
            case_number=str(case["case_number"]),
            prefix=build_case_prefix(case["court"], case_id),
            record=case,
        )
        return DocumentService(self.services, context, user)

    async def list_folders(self, token: str, user: User) -> list[FolderRead]:
        return await (await self._documents(token, user)).list_folders()

    async def list_documents(self, token: str, user: User, folder: str) -> list[DocumentRead]:
        return await (await self._documents(token, user)).list_documents(folder)

    async def open_document(
        self, token: str, user: User, folder: str, filename: str
    ) -> tuple[AsyncIterator[bytes], str]:
        return await (await self._documents(token, user)).open_document(folder, filename)

    # ---- arguments: kept as they are made, merged into Court Proceedings at the end ---------

    async def list_arguments(self, token: str, user: User) -> CourtArguments:
        record, _ = await self._participant(token, user)
        return await self._arguments(record)

    async def _arguments(self, record: dict[str, Any]) -> CourtArguments:
        items = [to_court_argument(item) for item in await self.roster.list_arguments(record["id"])]
        return CourtArguments(
            items=items, ended_at=record.get("ended_at"), record_filename=record.get("record_filename")
        )

    async def _case_for(self, record: dict[str, Any]) -> dict[str, Any]:
        case_id = str(record.get("case_id") or "")
        case = await self.cases.get(case_id) if case_id else None
        if case is None:
            raise AppError(
                404, "case_not_found", "This hearing isn't linked to a saved case, so it can't keep a record."
            )
        return {**case, "id": case_id}

    async def add_argument(
        self, token: str, user: User, body: CourtArgumentCreate, audio: tuple[bytes, str] | None
    ) -> CourtArguments:
        """Records an argument by the signed-in judge or advocate while the hearing runs: the
        entry (temporary until the Lead Judge ends the hearing), and its text and recording as
        files in the case's storage, by hearing and speaker. Sending the same id again changes
        nothing."""
        record, me = await self._participant(token, user)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing; no more arguments are taken.")
        hearing_id = record["id"]
        argument_id = body.id.hex
        if await self.roster.get_argument(hearing_id, argument_id) is None:
            case = await self._case_for(record)
            said_at = get_utc_now()
            base = build_argument_path(record, case, me, said_at, argument_id)
            text_path = f"{base}.txt"
            await self.services.blob_store.put(text_path, body.text.encode("utf-8"), config.CONTENT_TYPES[".txt"])
            entry: dict[str, Any] = {
                "author_name": me.name,
                "author_side": me.side,
                "author_user_id": user.id,
                "text": body.text,
                "created_at": said_at,
                "text_path": text_path,
            }
            if audio is not None:
                data, content_type = audio
                extension = config.AUDIO_EXTENSIONS.get(content_type, "webm")
                entry["audio_path"] = f"{base}.{extension}"
                entry["audio_content_type"] = content_type
                await self.services.blob_store.put(entry["audio_path"], data, content_type)
            await self.roster.save_argument(hearing_id, argument_id, entry)
            argument = CourtArgument.model_validate(
                {**entry, "id": argument_id, "has_audio": bool(entry.get("audio_path"))}
            )
            hearing_hub.publish(hearing_id, {"type": "argument", "argument": argument.model_dump()})
            hearing_hub.set_speaking(hearing_id, me.name, None)  # the live words became this argument
        return await self._arguments(record)

    async def speaking(self, token: str, user: User, text: str) -> None:
        """An advocate's words as they dictate an argument, pushed to everyone else in the hearing
        ("Kapil Sibal is speaking…"); empty text: they stopped without saving. Saving the argument
        clears it too. Nothing is stored. The participant check is reused for a minute, so a long
        dictation doesn't read the hearing from Firestore every second."""
        hearing_id, me = await self._speaker(token, user)
        if not text.strip():
            hearing_hub.set_speaking(hearing_id, me.name, None)
            return
        hearing_hub.set_speaking(
            hearing_id,
            me.name,
            {
                "type": "speaking",
                "name": me.name,
                "side": me.side,
                "text": text[-config.ARGUMENT_MAX_CHARS :],
                "at": get_utc_now(),
                "_t": time.monotonic(),
            },
        )

    async def _speaker(self, token: str, user: User) -> tuple[str, Participant]:
        key = (token, user.id)
        cached = _SPEAKER_CHECKS.get(key)
        if cached and cached[0] > time.monotonic():
            return cached[1], cached[2]
        record, me = await self._participant(token, user)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates argue.")
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing.")
        _SPEAKER_CHECKS[key] = (time.monotonic() + config.SPEAKING_CHECK_SECONDS, record["id"], me)
        if len(_SPEAKER_CHECKS) > 1_000:  # keep it small
            _SPEAKER_CHECKS.pop(next(iter(_SPEAKER_CHECKS)))
        return record["id"], me

    async def argument_audio(self, token: str, user: User, argument_id: str) -> tuple[AsyncIterator[bytes], str]:
        record, _ = await self._participant(token, user)
        argument = await self.roster.get_argument(record["id"], argument_id)
        if argument is None or not argument.get("audio_path"):
            raise AppError(404, "audio_not_found", "No recording was saved with this argument.")
        return self.services.blob_store.stream(argument["audio_path"]), str(
            argument.get("audio_content_type") or "audio/webm"
        )

    async def argue(self, token: str, user: User, body: CourtAiArgumentCreate) -> CourtArguments:
        """The AI button: the AI makes the next submission for the person who pressed it (an
        advocate's side, or the bench's questions for a judge), from the case's documents (their
        own Retrieval settings) and the arguments so far, with the model they chose. It is
        posted at once as "arguing" (everyone sees it), then filled in; charged to the Lead
        Judge. Sending the same id again changes nothing."""
        record, me = await self._participant(token, user)
        if me.side == "bench":
            raise AppError(
                403,
                "judges_do_not_argue",
                "Judges don't argue: use AI in Order to draft the order, or ask the AI judge.",
            )
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing; no more arguments are taken.")
        hearing_id = record["id"]
        argument_id = body.id.hex
        if await self.roster.get_argument(hearing_id, argument_id) is not None:
            return await self._arguments(record)
        lead_user_id = record.get("lead_user_id")
        if not lead_user_id:
            raise AppError(
                409, "lead_not_in_court", "The Lead Judge must open this hearing in Court Room before the AI can argue."
            )
        billing = BillingService(self.services, str(lead_user_id))
        await billing.ensure_can_spend()
        spec = await ModelService(self.services).get_spec_with_level(body.model_id, None)  # 422 if not enabled
        case = await self._case_for(record)
        earlier = await self.roster.list_arguments(hearing_id)
        entry: dict[str, Any] = {
            "author_name": me.name,
            "author_side": me.side,
            "author_user_id": user.id,
            "text": "",
            "is_ai": True,
            "has_prompt": True,
            "status": "arguing",
            "model_label": spec.label,
            "created_at": get_utc_now(),
        }
        await self.roster.save_argument(hearing_id, argument_id, entry)
        self._publish_argument(hearing_id, argument_id, entry)  # everyone sees "arguing…"
        base = build_argument_path(record, case, me, str(entry["created_at"]), argument_id)

        async def keep_voice(wav: bytes) -> None:  # the AI's voice becomes the argument's recording
            audio_path = f"{base}.wav"
            await self.services.blob_store.put(audio_path, wav, "audio/wav")
            saved = await self.roster.get_argument(hearing_id, argument_id)
            if saved is not None and saved.get("status") == "made":
                saved |= {"audio_path": audio_path, "audio_content_type": "audio/wav"}
                await self.roster.save_argument(hearing_id, argument_id, saved)
                self._publish_argument(hearing_id, argument_id, saved)

        voice = await self.voice_reader(record, me, billing, argument_id, on_audio=keep_voice)
        try:
            entry |= await self._argue(
                record, case, me, user.id, spec, earlier, billing, argument_id, voice, body.thinking_level
            )
            entry["text_path"] = f"{base}.txt"
            await self.services.blob_store.put(
                entry["text_path"], str(entry["text"]).encode("utf-8"), config.CONTENT_TYPES[".txt"]
            )
        except Exception as error:
            if voice is not None:
                voice.cancel()
            if not isinstance(error, AppError):
                logger.exception("AI argument failed", extra={"fields": {"hearing_id": hearing_id}})
            detail = error.detail if isinstance(error, AppError) else None
            text = str(detail["message"]) if isinstance(detail, dict) else "The AI couldn't argue. Try again."
            entry |= {"status": "failed", "error": text}
        hearing_hub.set_speaking(hearing_id, me.name, None)  # the live words became the argument
        await self.roster.save_argument(hearing_id, argument_id, entry)
        self._publish_argument(hearing_id, argument_id, entry)
        if voice is not None:
            voice.text_saved()  # its recording may be attached now
        return await self._arguments(record)

    async def argument_prompt(self, token: str, user: User, argument_id: str) -> TurnPromptRead:
        """The prompt an AI argument was made with: for the one who pressed AI and the Lead Judge."""
        record = await self._own_ai_argument(token, user, argument_id)
        saved = await self.roster.get_argument_extra(record["id"], argument_id, "prompt")
        if saved is None:
            raise AppError(404, "prompt_not_saved", "The prompt wasn't kept for this argument.")
        argument = await self.roster.get_argument(record["id"], argument_id) or {}
        return TurnPromptRead.model_validate(hide_brief(saved, user.id == argument.get("author_user_id")))

    async def argument_passages(self, token: str, user: User, argument_id: str) -> TurnPassagesRead:
        """Every passage the search found for an AI argument, with its scores and its [n] if sent."""
        record = await self._own_ai_argument(token, user, argument_id)
        saved = await self.roster.get_argument_extra(record["id"], argument_id, "passages")
        if saved is None:
            raise AppError(404, "passages_not_saved", "The passages weren't kept for this argument.")
        return TurnPassagesRead.model_validate(saved)

    async def brief_text(self, hearing_id: str, user_id: str) -> str:
        saved = await self.roster.get_brief(hearing_id, user_id)
        return str((saved or {}).get("text", "")).strip()

    async def get_brief(self, token: str, user: User) -> AiBriefRead:
        """Your points for the AI advocate in this hearing (advocates only; private to you)."""
        record, me = await self._participant(token, user)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates brief the AI advocate.")
        return AiBriefRead.model_validate(await self.roster.get_brief(record["id"], user.id) or {})

    async def save_brief(self, token: str, user: User, body: AiBriefUpdate) -> AiBriefRead:
        """Saved as typed: the AI uses the latest the next time it argues or answers for you."""
        record, me = await self._participant(token, user)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates brief the AI advocate.")
        data = {"text": body.text.strip(), "updated_at": get_utc_now()}
        await self.roster.save_brief(record["id"], user.id, data)
        return AiBriefRead.model_validate(data)

    async def _own_ai_argument(self, token: str, user: User, argument_id: str) -> dict[str, Any]:
        record, _ = await self._participant(token, user)
        argument = await self.roster.get_argument(record["id"], argument_id)
        if argument is None or not argument.get("is_ai"):
            raise AppError(404, "argument_not_found", "That AI argument isn't in this hearing.")
        if user.id not in (argument.get("author_user_id"), record.get("lead_user_id")):
            raise AppError(403, "not_your_argument", "Only the one who pressed AI and the Lead Judge can see this.")
        return record

    @staticmethod
    def _publish_argument(hearing_id: str, argument_id: str, entry: dict[str, Any]) -> None:
        argument = to_court_argument({**entry, "id": argument_id})
        hearing_hub.publish(hearing_id, {"type": "argument", "argument": argument.model_dump()})

    async def voice_reader(
        self,
        record: dict[str, Any],
        me: Participant,
        billing: BillingService,
        voice_id: str,
        *,
        on_audio: Callable[[bytes], Awaitable[None]] | None = None,
    ) -> VoiceReader | None:
        """The AI advocate's voice for `me`, if a Live Voice model is enabled (None: text only)."""
        spec = await ModelRepository(self.services.db).get_single_enabled_spec("live_voice")
        if spec is None:
            return None
        role, _ = COURT_ARGUE_DUTIES.get(me.side, ("counsel", ""))
        return VoiceReader(
            self.services.speech,
            spec,
            billing,
            hearing_id=str(record["id"]),
            voice_id=voice_id,
            name=me.name,
            side=me.side,
            role=role,
            voice_name=await self._advocate_voice(me.name),
            on_audio=on_audio,
        )

    async def _advocate_voice(self, name: str) -> str | None:
        """The preset voice chosen for this advocate in Master -> Advocates (None: the default)."""
        with contextlib.suppress(AppError):  # a name with no letters has no id
            lawyer_id = build_lawyer_id(name)
            for lawyer in await self.lawyers.list_all():
                if str(lawyer["id"]) == lawyer_id:
                    voice = str(lawyer.get("voice") or "")
                    return voice if voice in config.LIVE_VOICE_PRESETS else None
        return None

    async def _argue(
        self,
        record: dict[str, Any],
        case: dict[str, Any],
        me: Participant,
        user_id: str,
        spec: ModelSpec,
        earlier: list[dict[str, Any]],
        billing: BillingService,
        argument_id: str,
        voice: VoiceReader | None = None,
        thinking_level: str | None = None,
    ) -> dict[str, Any]:
        role, duty = COURT_ARGUE_DUTIES[me.side]

        def show_words(text: str) -> None:  # the others see (and, with a voice, hear) it as written
            hearing_hub.set_speaking(
                record["id"],
                me.name,
                {
                    "type": "speaking",
                    "name": me.name,
                    "side": me.side,
                    "text": text[-config.ARGUMENT_MAX_CHARS :],
                    "is_ai": True,
                    "model_label": spec.label,
                    "at": get_utc_now(),
                    "_t": time.monotonic(),
                },
            )
            if voice is not None:
                voice.feed(text)

        bench_items = await self.roster.list_bench(record["id"])
        brief = await self.brief_text(record["id"], user_id)
        made = await self.generate(
            record,
            case,
            user_id,
            spec,
            billing,
            query=build_argue_query(case, me.side, earlier, config.AI_ARGUMENT_QUERY_MAX_CHARS),
            prompt=COURT_ARGUE_PROMPT,
            inputs={
                "system": COURT_ARGUE_SYSTEM_PROMPT.format(name=me.name, role=role, duty=duty),
                "transcript": build_transcript(earlier, config.AI_ARGUMENT_TRANSCRIPT_MAX_CHARS)
                + format_bench_transcript(bench_items),
                "own_points": build_own_points(earlier, me.side, config.AI_ARGUMENT_OWN_POINTS_MAX_CHARS),
                "brief": brief or "None given.",
                "name": me.name,
            },
            run_name="court_argue",
            on_text=show_words,
            thinking_level=thinking_level,
        )
        if voice is not None:
            voice.finish(made.text[: config.ARGUMENT_MAX_CHARS])
        await self.roster.save_argument_extra(record["id"], argument_id, "prompt", {**made.prompt, "brief": brief})
        await self.roster.save_argument_extra(record["id"], argument_id, "passages", made.passages)
        return {"status": "made", "text": made.text[: config.ARGUMENT_MAX_CHARS], "sources": made.sources}

    async def generate(
        self,
        record: dict[str, Any],
        case: dict[str, Any],
        user_id: str,
        spec: ModelSpec,
        billing: BillingService,
        *,
        query: str,
        prompt: ChatPromptTemplate,
        inputs: dict[str, str],
        run_name: str,
        on_text: Callable[[str], None] | None = None,
        thinking_level: str | None = None,
    ) -> Generated:
        """The AI's text for the hearing (an argument, the AI judge's question, a reply or an
        order draft): material from the case's documents with `user_id`'s Retrieval settings
        (their Max Token is its length), then `prompt` with `inputs` plus the case details and
        that material. Charged to `billing` (the Lead Judge). With `on_text`, the text is streamed
        and `on_text` gets it so far, about every LIVE_AI_TEXT_SECONDS (live words for the others)."""
        models = ModelService(self.services)
        settings = await self._retrieval_for(record, user_id)
        model = self.services.model_factory(
            spec,
            max_tokens=await models.get_max_output_tokens(spec, settings.max_output_tokens),
            temperature=config.CHAT_TEMPERATURE,
            thinking_level=pick_thinking_level(spec, thinking_level),
        )
        context = CaseContext(
            id=case["id"],
            case_number=str(case["case_number"]),
            prefix=build_case_prefix(case["court"], case["id"]),
            record=case,
        )
        reader = User(id="court-room", email=None)
        folders = await DocumentService(self.services, context, reader).list_folder_names()
        await check_summaries(self.services, context, reader, folders, settings)
        reranker = (
            self.services.reranker_factory(await models.get_rerank_spec(settings.rerank_model_id))
            if settings.rerank_model_id
            else None
        )
        gathered = await gather_answer_material(
            self.services, context, reader, billing, query, folders, settings, reranker
        )
        sources = build_sources(select_hits(gathered.result.hits, max_chars=config.RAG_MAX_CONTEXT_CHARS))
        full_inputs = {**inputs, "case_block": format_case_block(case), "context": format_sources(sources)}
        prompt_chars = sum(len(str(value)) for value in full_inputs.values())
        started = time.monotonic()
        run_config: RunnableConfig = {
            "run_name": run_name,
            "tags": ["court", spec.id],
            "metadata": {"hearing_id": record["id"]},
        }
        with reporting_model_errors(spec.label, spec.provider):
            if on_text is None:
                reply = await prompt.pipe(model).ainvoke(full_inputs, config=run_config)
            else:
                reply = await stream_with_live_text(prompt.pipe(model), full_inputs, run_config, on_text)
        text = get_message_text(reply).strip()
        is_cut_off = has_hit_output_limit(reply)
        if not text:
            raise AppError(502, "empty_answer", "The model returned nothing. Try again.")
        await billing.charge(
            model_id=spec.id,
            model_label=spec.label,
            kind="chat",
            usage=get_usage(reply, prompt_chars=prompt_chars),
            is_cut_off=is_cut_off,
            duration_seconds=time.monotonic() - started,
        )
        return Generated(
            text=text,
            model_label=spec.label,
            sources=[
                {"citation_number": source.citation_number, "category": source.category, "filename": source.filename}
                for source in sources
            ],
            prompt=build_prompt_record(prompt.format_messages(**full_inputs)),
            passages=build_passages_record(gathered.result, sources, gathered.used),
        )

    async def ai_context(
        self, token: str, user: User, model_id: str
    ) -> tuple[dict[str, Any], Participant, dict[str, Any], ModelSpec, BillingService]:
        """For an AI action in a running hearing: the hearing, you, its case, the chosen enabled
        chat model (422 otherwise) and the Lead Judge's billing (who pays)."""
        record, me = await self._participant(token, user)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing.")
        lead_user_id = record.get("lead_user_id")
        if not lead_user_id:
            raise AppError(
                409, "lead_not_in_court", "The Lead Judge must open this hearing in Court Room before the AI can help."
            )
        billing = BillingService(self.services, str(lead_user_id))
        await billing.ensure_can_spend()
        spec = await ModelService(self.services).get_spec_with_level(model_id, None)
        return record, me, await self._case_for(record), spec, billing

    async def save_retrieval(self, hearing_id: str, body: RetrievalSettingsCreate, user: User) -> RetrievalSettingsRead:
        """The Lead Judge's own Retrieval settings (Court Room, between the advocates and
        Arguments): the AI answers the Lead Judge's questions with them."""
        await self.hearing(hearing_id, user)  # today's hearing, and you are its Lead Judge
        record = await self.roster.get(hearing_id)
        if record is None:  # deleted a moment ago
            raise AppError(404, "hearing_not_found", "This hearing no longer exists.")
        return await self._save_retrieval(record, user.id, body)

    async def call_on(self, hearing_id: str, body: FloorCreate, user: User) -> Floor | None:
        """The Lead Judge calls on an advocate (or, with no name, ends the call): saved on the
        hearing and pushed at once, so that advocate's page highlights their name."""
        await self.hearing(hearing_id, user)  # today's hearing, and you are its Lead Judge
        record = await self.roster.get(hearing_id) or {}
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The hearing has ended.")
        floor: dict[str, Any] | None = None
        current = record.get("floor")
        if body.add_minutes:
            if not current or current.get("name") != body.name:
                raise AppError(409, "not_called_on", f"{body.name} isn't the advocate called on.")
            floor = {**current, **extend_floor(current, body.add_minutes)}
        elif body.name:
            petitioner_advocates, respondent_advocates, _ = await self._advocates_and_case(record)
            side = (
                "petitioner"
                if body.name in petitioner_advocates
                else "respondent"
                if body.name in respondent_advocates
                else None
            )
            if side is None:
                raise AppError(422, "not_an_advocate", f"{body.name} isn't an advocate on this case.")
            attendance = record.get("attendance") or []
            if not any(item.get("name") == body.name and item.get("side") == side for item in attendance):
                raise AppError(
                    409,
                    "advocate_not_joined",
                    f"{body.name} hasn't joined the hearing yet: call on them once they join.",
                )
            now = get_utc_now()
            floor = {"name": body.name, "side": side, "called_at": now, "time_limit_minutes": None, "ends_at": None}
            if body.time_limit_minutes:
                floor |= {
                    "time_limit_minutes": body.time_limit_minutes,
                    "ends_at": add_minutes_to(now, body.time_limit_minutes),
                }
        await self.roster.save(hearing_id, {"floor": floor})
        hearing_hub.publish(hearing_id, {"type": "floor", "floor": floor})
        return Floor.model_validate(floor) if floor else None

    async def end_hearing(self, hearing_id: str, user: User) -> CourtArguments:
        """The Lead Judge ends the hearing: every argument, in time order, is merged into one
        record in the case's Court Proceedings folder (indexed for search; charged to the Lead
        Judge), and the Arguments box closes. Today's hearing, or an earlier one not ended
        (Court Room -> Previous Hearing)."""
        record = await self._lead_record(hearing_id, user)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "This hearing has already been ended.")
        case = await self._case_for(record)
        arguments = [
            argument
            for argument in await self.roster.list_arguments(hearing_id)
            if argument.get("status", "made") == "made"
        ]
        bench_items = [
            item for item in await self.roster.list_bench(hearing_id) if item.get("status", "made") == "made"
        ]
        record_filename = None
        if arguments or bench_items:
            context = CaseContext(
                id=case["id"],
                case_number=str(case["case_number"]),
                prefix=build_case_prefix(case["court"], case["id"]),
                record=case,
            )
            document, _ = await DocumentService(self.services, context, user).create_transcript(
                build_record_label(record),
                render_record(record, case, arguments, bench_items),
                ChunkingCreate(),
                idempotency_key=f"end-hearing-{hearing_id}",
                source="court_room",
                details={
                    "judges": get_bench_names(record),
                    "hearing_date": format_hearing_date(str(record.get("hearing_date", ""))),
                    "hearing_date_iso": str(record.get("hearing_date", "")) or None,
                },
            )
            record_filename = document.filename
        ended: dict[str, Any] = {"ended_at": get_utc_now(), "ended_by": user.id, "record_filename": record_filename}
        if record.get("cross_exam") and not record["cross_exam"].get("ended_at"):
            ended["cross_exam"] = {**record["cross_exam"], "ended_at": ended["ended_at"]}
        await self.roster.save(hearing_id, ended)
        hearing_hub.publish(
            hearing_id, {"type": "ended", "ended_at": ended["ended_at"], "record_filename": record_filename}
        )
        return await self._arguments({**record, **ended})

    # ---- the hearing's conversation -----------------------------------------------------

    async def hearing_events(self, token: str, user: User) -> str:
        """Checks who you are once, for the push stream (GET /join/{token}/events); the hearing's id."""
        record, _ = await self._participant(token, user)
        return str(record["id"])

    async def list_messages(self, token: str, user: User) -> list[CourtMessage]:
        record, _ = await self._participant(token, user)
        return [to_court_message(message) for message in await self.roster.list_messages(record["id"])]

    async def ask(self, token: str, user: User, body: CourtMessageCreate) -> CourtMessage:
        """Posts a question to the hearing's conversation and the AI's answer to it.

        The question is saved first (so everyone sees it, marked answering), then answered
        from the case's documents with every earlier turn as history, and charged to the
        Lead Judge. Sending the same id again returns the saved turn."""
        record, me = await self._participant(token, user)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing; the conversation is closed.")
        hearing_id = record["id"]
        message_id = body.id.hex
        if (existing := await self.roster.get_message(hearing_id, message_id)) is not None:
            return to_court_message(existing)
        lead_user_id = record.get("lead_user_id")
        if not lead_user_id:
            raise AppError(
                409,
                "lead_not_in_court",
                "The Lead Judge must open this hearing in Court Room before the AI can answer.",
            )
        billing = BillingService(self.services, str(lead_user_id))
        await billing.ensure_can_spend()
        earlier = await self.roster.list_messages(hearing_id)
        history = build_history(earlier)
        if count_tokens_approximately(history) > config.COURT_CHAT_HISTORY_MAX_TOKENS:
            raise AppError(
                422, "conversation_full", "This hearing's conversation is too long for the AI to remember in full."
            )
        message: dict[str, Any] = {
            "author_name": me.name,
            "author_side": me.side,
            "author_user_id": user.id,
            "question": body.question,
            "status": "answering",
            "created_at": get_utc_now(),
        }
        await self.roster.save_message(hearing_id, message_id, message)
        publish_message(hearing_id, {**message, "id": message_id})  # everyone sees it, "answering"
        try:
            message |= await self._answer(record, message, history, billing)
        except Exception as error:
            if not isinstance(error, AppError):
                logger.exception("Court conversation answer failed", extra={"fields": {"hearing_id": hearing_id}})
            detail = error.detail if isinstance(error, AppError) else None
            text = str(detail["message"]) if isinstance(detail, dict) else "The AI couldn't answer. Try again."
            message |= {"status": "failed", "error": text, "answered_at": get_utc_now()}
        await self.roster.save_message(hearing_id, message_id, message)
        publish_message(hearing_id, {**message, "id": message_id})  # and the answer, as soon as it's in
        return to_court_message({**message, "id": message_id})

    async def _answer(
        self, record: dict[str, Any], message: dict[str, Any], history: list[BaseMessage], billing: BillingService
    ) -> dict[str, Any]:
        case_id = record.get("case_id")
        case = await self.cases.get(case_id) if case_id else None
        models = ModelService(self.services)
        _, default_id = await models.list_options()
        if not default_id:
            raise AppError(503, "no_chat_model", "No chat model is enabled. An admin enables one in Master.")
        spec = await models.get_spec_with_level(default_id, None)
        settings = await self._retrieval_for(record, str(message.get("author_user_id", "")))
        model = self.services.model_factory(
            spec,
            max_tokens=await models.get_max_output_tokens(spec, settings.max_output_tokens),
            temperature=config.CHAT_TEMPERATURE,
            thinking_level=None,
        )
        sources = []
        used: dict[str, Any] | None = None
        warnings: list[str] = []
        if case is not None and case_id:
            context = CaseContext(
                id=case_id,
                case_number=str(case["case_number"]),
                prefix=build_case_prefix(case["court"], case_id),
                record=case,
            )
            reader = User(id="court-room", email=None)
            folders = await DocumentService(self.services, context, reader).list_folder_names()
            await check_summaries(self.services, context, reader, folders, settings)
            reranker = (
                self.services.reranker_factory(await models.get_rerank_spec(settings.rerank_model_id))
                if settings.rerank_model_id
                else None
            )
            gathered = await gather_answer_material(
                self.services, context, reader, billing, str(message["question"]), folders, settings, reranker
            )
            used, warnings = gathered.used, gathered.result.warnings
            sources = build_sources(select_hits(gathered.result.hits, max_chars=config.RAG_MAX_CONTEXT_CHARS))
        inputs = {
            "history": history,
            "case_block": format_case_block(case or {"case_number": record.get("case_no", "")}),
            "context": format_sources(sources),
            "question": _ask_line(message),
        }
        prompt_chars = len(COURT_SYSTEM_PROMPT) + sum(len(str(value)) for value in inputs.values())
        started = time.monotonic()
        with reporting_model_errors(spec.label, spec.provider):
            reply = await (COURT_CHAT_PROMPT | model).ainvoke(
                inputs,
                config={"run_name": "court_turn", "tags": ["court", spec.id], "metadata": {"hearing_id": record["id"]}},
            )
        answer = get_message_text(reply)
        is_cut_off = has_hit_output_limit(reply)
        if not answer.strip():
            raise AppError(502, "empty_answer", "The model returned no answer. Try again.")
        await billing.charge(
            model_id=spec.id,
            model_label=spec.label,
            kind="chat",
            usage=get_usage(reply, prompt_chars=prompt_chars),
            is_cut_off=is_cut_off,
            duration_seconds=time.monotonic() - started,
        )
        return {
            "status": "answered",
            "answer": answer,
            "model_label": spec.label,
            "answered_at": get_utc_now(),
            "sources": [
                {"citation_number": source.citation_number, "category": source.category, "filename": source.filename}
                for source in sources
            ],
            "retrieval": used,
            "warnings": warnings,
        }
