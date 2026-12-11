"""Court Room: the Lead Judge's hearings today, and the hearing page for its bench and advocates.

The hearing page (`/join/<token>`) needs sign-in, but not the app's allowlist: an account is let
in only if its email is a bench judge's (Master -> Judges) or an advocate's on the case (Master
-> Advocates, and active on the case). There it can join, read every case document, and take
part in the hearing's conversation with the AI, which answers each message from the case's
documents and remembers every earlier turn. AI usage is charged to the Lead Judge.
"""

from __future__ import annotations

import datetime as dt
import logging
import secrets
import time
from collections.abc import AsyncIterator
from typing import Any

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage
from langchain_core.messages.utils import count_tokens_approximately

from app import config
from app.core.errors import AppError
from app.deps import CaseContext, User
from app.domain.hearing_dates import format_hearing_date
from app.domain.paths import build_case_prefix, build_safe_segment
from app.domain.vocabulary import build_case_vocabulary
from app.infra.container import Services
from app.llm.errors import reporting_model_errors
from app.llm.output import get_message_text, get_usage, has_hit_output_limit
from app.llm.prompts import COURT_CHAT_PROMPT, COURT_SYSTEM_PROMPT
from app.rag.context import build_sources, format_sources, select_hits
from app.repositories.base import get_utc_now
from app.repositories.cases import CaseRepository
from app.repositories.judges import JudgeRepository
from app.repositories.lawyers import LawyerRepository
from app.repositories.models import ModelRepository
from app.repositories.roster import RosterRepository
from app.schemas.chat import RetrievalSettingsCreate, RetrievalSettingsRead
from app.schemas.court_room import (
    Attendee,
    CourtArgument,
    CourtArgumentCreate,
    CourtArguments,
    CourtMessage,
    CourtMessageCreate,
    CourtRoomHearing,
    CourtRoomToday,
    JoinInfo,
    Participant,
)
from app.schemas.documents import ChunkingCreate, DocumentRead, FolderRead
from app.services.answer_material import check_summaries, gather_answer_material
from app.services.billing import BillingService
from app.services.cases import format_case_block
from app.services.documents import DocumentService
from app.services.models import ModelService
from app.services.roster import to_hearing_read

logger = logging.getLogger(__name__)

SIDE_TITLES: dict[str, str] = {"bench": "Bench", "petitioner": "Petitioner", "respondent": "Respondent"}
SIDE_LABELS: dict[str, str] = {
    "bench": "of the bench",
    "petitioner": "advocate for the petitioner",
    "respondent": "advocate for the respondent",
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


def render_record(record: dict[str, Any], case: dict[str, Any], arguments: list[dict[str, Any]]) -> str:
    """The hearing's arguments as a court-proceedings text: a heading, then each argument with
    its time (IST), who made it and what was said."""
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
    for argument in arguments:
        who = f"{argument.get('author_name', '')} ({SIDE_LABELS.get(str(argument.get('author_side')), '')})"
        lines += [f"[{_court_time(str(argument['created_at']))}] {who}:", str(argument.get("text", "")), ""]
    return "\n".join(lines).rstrip() + "\n"


def read_retrieval(record: dict[str, Any]) -> RetrievalSettingsRead:
    """A hearing's saved Retrieval settings; the defaults if none were set (or they no longer fit)."""
    try:
        return RetrievalSettingsRead.model_validate(record.get("retrieval") or {})
    except ValueError:
        return RetrievalSettingsRead()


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
            record_filename=record.get("record_filename"),
            my_judge_ids=[judge["id"] for judge in record.get("judges") or [] if judge["id"] in ids],
            attendance=[Attendee(**attendee) for attendee in attendance],
            live_dictation_model_label=await self._live_model_label(),
            retrieval=read_retrieval(record),
        )

    async def _live_model_label(self) -> str | None:
        spec = await ModelRepository(self.services.db).get_single_enabled_spec("live_transcribe")
        return spec.label if spec else None

    # ---- the hearing page (signed in; recognised by email) -----------------------------

    async def _open_hearing(self, token: str) -> dict[str, Any]:
        """The hearing a link belongs to; open only on its day and while still scheduled."""
        found = await self.roster.list_where("join_token", token)
        if not found:
            raise AppError(404, "join_link_unknown", "This link isn't valid. Ask the court for the link.")
        record = found[0]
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

    async def _participant(self, token: str, user: User) -> tuple[dict[str, Any], Participant]:
        record = await self._open_hearing(token)
        return record, await self._identify(record, user)

    async def join_info(self, token: str, user: User) -> JoinInfo:
        record, me = await self._participant(token, user)
        return await self._join_info(record, me)

    async def _join_info(self, record: dict[str, Any], me: Participant) -> JoinInfo:
        petitioner_advocates, respondent_advocates, case = await self._advocates_and_case(record)
        lead = next((str(judge["name"]) for judge in record.get("judges") or [] if judge.get("is_lead")), "")
        return JoinInfo(
            case_no=str(record.get("case_no", "")),
            case_name=str(case.get("case_name", "")),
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
            ended_at=record.get("ended_at"),
            me=me,
            live_dictation_model_label=await self._live_model_label(),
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
        return await self._join_info({**record, "attendance": attendance}, me)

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
        items = [
            CourtArgument.model_validate({**item, "has_audio": bool(item.get("audio_path"))})
            for item in await self.roster.list_arguments(record["id"])
        ]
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
        return await self._arguments(record)

    async def argument_audio(self, token: str, user: User, argument_id: str) -> tuple[AsyncIterator[bytes], str]:
        record, _ = await self._participant(token, user)
        argument = await self.roster.get_argument(record["id"], argument_id)
        if argument is None or not argument.get("audio_path"):
            raise AppError(404, "audio_not_found", "No recording was saved with this argument.")
        return self.services.blob_store.stream(argument["audio_path"]), str(
            argument.get("audio_content_type") or "audio/webm"
        )

    async def save_retrieval(self, hearing_id: str, body: RetrievalSettingsCreate, user: User) -> RetrievalSettingsRead:
        """The Lead Judge's Retrieval settings for the hearing (Court Room, between the advocates
        and Arguments): the AI answers every question in the hearing with them."""
        await self.hearing(hearing_id, user)  # today's hearing, and you are its Lead Judge
        if body.rerank_model_id:
            await ModelService(self.services).get_rerank_spec(body.rerank_model_id)  # 422 if not a Rank model
        await self.roster.save(hearing_id, {"retrieval": body.model_dump()})
        return RetrievalSettingsRead.model_validate(body.model_dump())

    async def end_hearing(self, hearing_id: str, user: User) -> CourtArguments:
        """The Lead Judge ends the hearing: every argument, in time order, is merged into one
        record in the case's Court Proceedings folder (indexed for search; charged to the Lead
        Judge), and the Arguments box closes."""
        await self.hearing(hearing_id, user)  # today's hearing, and you are its Lead Judge
        record = await self.roster.get(hearing_id) or {}
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "This hearing has already been ended.")
        case = await self._case_for(record)
        arguments = await self.roster.list_arguments(hearing_id)
        record_filename = None
        if arguments:
            context = CaseContext(
                id=case["id"],
                case_number=str(case["case_number"]),
                prefix=build_case_prefix(case["court"], case["id"]),
                record=case,
            )
            document, _ = await DocumentService(self.services, context, user).create_transcript(
                build_record_label(record),
                render_record(record, case, arguments),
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
        ended = {"ended_at": get_utc_now(), "ended_by": user.id, "record_filename": record_filename}
        await self.roster.save(hearing_id, ended)
        return await self._arguments({**record, **ended})

    # ---- the hearing's conversation -----------------------------------------------------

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
        try:
            message |= await self._answer(record, message, history, billing)
        except Exception as error:
            if not isinstance(error, AppError):
                logger.exception("Court conversation answer failed", extra={"fields": {"hearing_id": hearing_id}})
            detail = error.detail if isinstance(error, AppError) else None
            text = str(detail["message"]) if isinstance(detail, dict) else "The AI couldn't answer. Try again."
            message |= {"status": "failed", "error": text, "answered_at": get_utc_now()}
        await self.roster.save_message(hearing_id, message_id, message)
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
        settings = read_retrieval(record)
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
