"""Court Room -> Cross Exam: the Lead Judge starts a cross-examination of one of the case's
witnesses by one advocate; the advocate puts questions (their own, or the AI's, read aloud), the
witness answers on their own page (opened from a link, no sign-in; never by AI), everyone in the
hearing follows it live, and it goes into Court Proceedings with the arguments.

The questions and answers are kept with the hearing's arguments (kind cross_question /
cross_answer), so ending the hearing merges them into the record in time order."""

from __future__ import annotations

import hmac
import logging
import secrets
import time
from collections.abc import Callable
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import User
from app.llm.prompts import COURT_ARGUE_DUTIES, COURT_CROSS_PROMPT, COURT_CROSS_SYSTEM_PROMPT
from app.repositories.base import get_utc_now
from app.repositories.witnesses import WitnessRepository
from app.schemas.court_room import (
    CourtAiArgumentCreate,
    CourtArgumentCreate,
    CourtArguments,
    CrossExamRead,
    CrossExamStart,
    Participant,
    WitnessAnswerCreate,
    WitnessView,
)
from app.services.billing import BillingService
from app.services.court_room import (
    CourtRoomService,
    build_argument_path,
    to_court_argument,
    to_cross_exam_read,
)
from app.services.hearing_events import hearing_hub
from app.services.models import ModelService

logger = logging.getLogger(__name__)


def build_cross_transcript(items: list[dict[str, Any]], max_chars: int) -> str:
    """The questions and answers so far, oldest first (latest kept when long)."""
    lines = []
    for item in items:
        if item.get("status", "made") != "made" or not str(item.get("text", "")).strip():
            continue
        who = "Q" if item.get("kind") == "cross_question" else "A"
        by = f"{item.get('author_name', '')}" + (" [AI]" if item.get("is_ai") else "")
        lines.append(f"{who} ({by}): {item.get('text', '')}")
    text = "\n".join(lines)
    return text[-max_chars:] if text else "Nothing has been asked yet: open the cross-examination."


class CrossExamService:
    def __init__(self, services: Any) -> None:
        self.services = services
        self.court = CourtRoomService(services)
        self.roster = self.court.roster
        self.witnesses = WitnessRepository(services.db)

    # ---- the Lead Judge -------------------------------------------------------------------

    async def start(self, hearing_id: str, user: User, body: CrossExamStart) -> CrossExamRead:
        """Starts cross-examining a witness by one advocate (replacing any running one)."""
        await self.court.hearing(hearing_id, user)  # today's, and you are its Lead Judge
        record = await self.roster.get(hearing_id) or {}
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "This hearing has ended.")
        witness = await self.witnesses.get(str(record.get("case_id") or ""), body.witness_id)
        if witness is None:
            raise AppError(404, "witness_not_found", "Add the witness to this case first (Court Room -> Witness).")
        petitioners, respondents, _ = await self.court._advocates_and_case(record)
        side = "petitioner" if body.examiner_name in petitioners else "respondent"
        if body.examiner_name not in petitioners + respondents:
            raise AppError(422, "examiner_not_on_case", "Choose one of this case's advocates.")
        secret = secrets.token_urlsafe(config.JOIN_TOKEN_BYTES)
        exam = {
            "id": secrets.token_hex(8),
            "witness_id": body.witness_id,
            "witness_name": str(witness.get("name", "")),
            "examiner_name": body.examiner_name,
            "examiner_side": side,
            "started_at": get_utc_now(),
            "ended_at": None,
            "witness_link_token": f"{record['join_token']}.{secret}",
        }
        await self.roster.save(hearing_id, {"cross_exam": exam})
        self._publish_exam(hearing_id, exam)
        read = to_cross_exam_read(exam, is_lead=True)
        assert read is not None
        return read

    async def end(self, hearing_id: str, user: User) -> CrossExamRead | None:
        await self.court.hearing(hearing_id, user)
        record = await self.roster.get(hearing_id) or {}
        exam = record.get("cross_exam")
        if exam and not exam.get("ended_at"):
            exam = {**exam, "ended_at": get_utc_now()}
            await self.roster.save(hearing_id, {"cross_exam": exam})
            self._publish_exam(hearing_id, exam)
        return to_cross_exam_read(exam, is_lead=True)

    @staticmethod
    def _publish_exam(hearing_id: str, exam: dict[str, Any]) -> None:
        read = to_cross_exam_read(exam)
        hearing_hub.publish(hearing_id, {"type": "cross_exam", "cross_exam": read.model_dump() if read else None})

    # ---- the advocate who cross-examines ----------------------------------------------------

    async def _examiner(self, token: str, user: User) -> tuple[dict[str, Any], Participant, dict[str, Any]]:
        record, me = await self.court._participant(token, user)
        exam = record.get("cross_exam") or {}
        if not exam or exam.get("ended_at") or record.get("ended_at"):
            raise AppError(409, "no_cross_exam", "No cross-examination is running.")
        if me.name != exam.get("examiner_name"):
            raise AppError(403, "not_examiner", f"{exam.get('examiner_name')} is cross-examining.")
        return record, me, exam

    async def ask(
        self, token: str, user: User, body: CourtArgumentCreate, audio: tuple[bytes, str] | None
    ) -> CourtArguments:
        """The advocate's own question (typed or dictated, with its recording)."""
        record, me, exam = await self._examiner(token, user)
        entry_id = body.id.hex
        if await self.roster.get_argument(record["id"], entry_id) is None:
            case = await self.court._case_for(record)
            said_at = get_utc_now()
            base = build_argument_path(record, case, me, said_at, entry_id)
            entry: dict[str, Any] = {
                **self._turn(exam, "cross_question"),
                "author_name": me.name,
                "author_side": me.side,
                "author_user_id": user.id,
                "text": body.text,
                "created_at": said_at,
                "text_path": f"{base}.txt",
            }
            await self.services.blob_store.put(
                entry["text_path"], body.text.encode("utf-8"), config.CONTENT_TYPES[".txt"]
            )
            if audio is not None:
                data, content_type = audio
                entry["audio_path"] = f"{base}.{config.AUDIO_EXTENSIONS.get(content_type, 'webm')}"
                entry["audio_content_type"] = content_type
                await self.services.blob_store.put(entry["audio_path"], data, content_type)
            await self._save(record["id"], entry_id, entry)
            hearing_hub.set_speaking(record["id"], me.name, None)
        return await self.court._arguments(record)

    async def ask_ai(self, token: str, user: User, body: CourtAiArgumentCreate) -> CourtArguments:
        """The AI puts the advocate's next question, from the case documents and the answers so
        far (and their Points for the AI); shown live and read aloud; charged to the Lead Judge."""
        record, me, exam = await self._examiner(token, user)
        hearing_id = record["id"]
        entry_id = body.id.hex
        if await self.roster.get_argument(hearing_id, entry_id) is not None:
            return await self.court._arguments(record)
        lead_user_id = record.get("lead_user_id")
        if not lead_user_id:
            raise AppError(409, "lead_not_in_court", "The Lead Judge must open this hearing first.")
        billing = BillingService(self.services, str(lead_user_id))
        await billing.ensure_can_spend()
        spec = await ModelService(self.services).get_spec_with_level(body.model_id, None)
        case = await self.court._case_for(record)
        entry: dict[str, Any] = {
            **self._turn(exam, "cross_question"),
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
        await self._save(hearing_id, entry_id, entry)
        voice = await self.court.voice_reader(record, me, billing, entry_id)
        try:
            turns = self._exam_turns(await self.roster.list_arguments(hearing_id), exam["id"])
            role = COURT_ARGUE_DUTIES[me.side][0]

            def show_words(text: str) -> None:
                hearing_hub.set_speaking(
                    hearing_id,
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

            last_answer = next(
                (str(item.get("text", "")) for item in reversed(turns) if item.get("kind") == "cross_answer"), ""
            )
            brief = await self.court.brief_text(hearing_id, user.id)
            made = await self.court.generate(
                record,
                case,
                user.id,
                spec,
                billing,
                query=f"{exam['witness_name']} {last_answer}"[: config.AI_ARGUMENT_QUERY_MAX_CHARS],
                prompt=COURT_CROSS_PROMPT,
                inputs={
                    "system": COURT_CROSS_SYSTEM_PROMPT.format(name=me.name, role=role, witness=exam["witness_name"]),
                    "transcript": build_cross_transcript(turns, config.AI_ARGUMENT_TRANSCRIPT_MAX_CHARS),
                    "brief": brief or "None given.",
                    "name": me.name,
                    "witness": exam["witness_name"],
                },
                run_name="court_cross_question",
                on_text=show_words,
                thinking_level=body.thinking_level,
            )
            text = made.text.strip()[: config.ARGUMENT_MAX_CHARS]
            if voice is not None:
                voice.finish(text)
            await self.roster.save_argument_extra(hearing_id, entry_id, "prompt", {**made.prompt, "brief": brief})
            await self.roster.save_argument_extra(hearing_id, entry_id, "passages", made.passages)
            entry |= {"status": "made", "text": text}
        except Exception as error:
            if voice is not None:
                voice.cancel()
            if not isinstance(error, AppError):
                logger.exception("AI cross-examination question failed", extra={"fields": {"hearing_id": hearing_id}})
            detail = error.detail if isinstance(error, AppError) else None
            message = str(detail["message"]) if isinstance(detail, dict) else "The AI couldn't ask. Try again."
            entry |= {"status": "failed", "error": message}
        hearing_hub.set_speaking(hearing_id, me.name, None)
        await self._save(hearing_id, entry_id, entry)
        if voice is not None:
            voice.text_saved()
        return await self.court._arguments(record)

    # ---- the witness (by the link) ----------------------------------------------------------

    async def _witness_hearing(self, link_token: str) -> tuple[dict[str, Any], dict[str, Any]]:
        join_token, _, _ = link_token.partition(".")
        try:
            record = await self.court._open_hearing(join_token)
        except AppError as error:
            raise AppError(404, "witness_link_unknown", "This link isn't valid. Ask the court for the link.") from error
        exam = record.get("cross_exam") or {}
        if not exam or not hmac.compare_digest(str(exam.get("witness_link_token", "")), link_token):
            raise AppError(404, "witness_link_unknown", "This link isn't valid. Ask the court for the link.")
        return record, exam

    async def witness_view(self, link_token: str) -> WitnessView:
        record, exam = await self._witness_hearing(link_token)
        turns = self._exam_turns(await self.roster.list_arguments(record["id"]), exam["id"])
        return WitnessView(
            case_no=str(record.get("case_no", "")),
            court=str(record.get("court", "")),
            court_no=str(record.get("court_no", "")),
            witness_name=exam["witness_name"],
            examiner_name=exam["examiner_name"],
            examiner_side=exam["examiner_side"],
            is_running=not exam.get("ended_at") and not record.get("ended_at"),
            items=[to_court_argument(item) for item in turns],
        )

    async def witness_events(self, link_token: str) -> tuple[str, Callable[[dict[str, Any]], bool]]:
        """The hearing to listen to, and which of its events the witness gets: this
        cross-examination's questions and answers, the examiner's live words and voice, and its
        end (never the arguments, the conversation or anyone's audio/video)."""
        record, exam = await self._witness_hearing(link_token)

        def keep(event: dict[str, Any]) -> bool:
            kind = event.get("type")
            if kind == "argument":
                return bool((event.get("argument") or {}).get("exam_id") == exam["id"])
            if kind in ("speaking", "voice"):
                return bool(event.get("name") == exam["examiner_name"])
            return kind in ("hello", "cross_exam", "ended")

        return str(record["id"]), keep

    async def answer(self, link_token: str, body: WitnessAnswerCreate) -> WitnessView:
        """The witness's own answer (typed or dictated in their browser; never by AI)."""
        record, exam = await self._witness_hearing(link_token)
        if exam.get("ended_at") or record.get("ended_at"):
            raise AppError(409, "no_cross_exam", "The cross-examination has ended.")
        entry_id = body.id.hex
        if await self.roster.get_argument(record["id"], entry_id) is None:
            entry = {
                **self._turn(exam, "cross_answer"),
                "author_name": exam["witness_name"],
                "author_side": "witness",
                "text": body.text,
                "created_at": get_utc_now(),
            }
            await self._save(record["id"], entry_id, entry)
        return await self.witness_view(link_token)

    # ---- helpers ------------------------------------------------------------------------------

    @staticmethod
    def _turn(exam: dict[str, Any], kind: str) -> dict[str, Any]:
        return {"kind": kind, "exam_id": exam["id"], "witness_name": exam["witness_name"]}

    @staticmethod
    def _exam_turns(arguments: list[dict[str, Any]], exam_id: str) -> list[dict[str, Any]]:
        return [item for item in arguments if item.get("exam_id") == exam_id]

    async def _save(self, hearing_id: str, entry_id: str, entry: dict[str, Any]) -> None:
        await self.roster.save_argument(hearing_id, entry_id, entry)
        argument = to_court_argument({**entry, "id": entry_id})
        hearing_hub.publish(hearing_id, {"type": "argument", "argument": argument.model_dump()})
