"""The bench's questions in Court Room, and the advocates' replies, one at a time.

Two windows: "human" (a judge's own words, dictated or typed) and "ai" (the AI judge's, made
when a judge presses AI). A question is for all counsel or for one advocate. The first advocate
it is open to who presses Reply holds the turn; the others wait until they reply, give up the
turn, or it runs out (REPLY_TURN_MAX_MINUTES). Every change is pushed to everyone in the hearing.
"""

from __future__ import annotations

import logging
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import User
from app.infra.container import Services
from app.llm.prompts import (
    COURT_ARGUE_DUTIES,
    COURT_BENCH_QUESTION_SYSTEM_PROMPT,
    COURT_ORDER_SYSTEM_PROMPT,
    COURT_REPLY_SYSTEM_PROMPT,
    COURT_TASK_PROMPT,
)
from app.repositories.base import get_utc_now
from app.schemas.court_room import (
    AiDraft,
    AiDraftCreate,
    BenchAiQuestionCreate,
    BenchAiReplyCreate,
    BenchItem,
    BenchQuestionCreate,
    BenchReplyCreate,
    BenchThread,
    Participant,
)
from app.services.court_room import (
    CourtRoomService,
    add_minutes_to,
    build_transcript,
    format_bench_transcript,
    hide_brief,
)
from app.services.hearing_events import hearing_hub

logger = logging.getLogger(__name__)


def to_bench_item(item: dict[str, Any]) -> BenchItem:
    return BenchItem.model_validate(item)


def get_live_turn(question: dict[str, Any], now: str) -> dict[str, Any] | None:
    """The question's reply turn while it lasts (ISO UTC strings compare in time order)."""
    turn = question.get("replying")
    return turn if turn and str(turn.get("ends_at", "")) > now else None


def build_hearing_transcript(arguments: list[dict[str, Any]], bench: list[dict[str, Any]]) -> str:
    return build_transcript(arguments, config.AI_ARGUMENT_TRANSCRIPT_MAX_CHARS) + format_bench_transcript(bench)


class BenchService:
    def __init__(self, services: Services) -> None:
        self.services = services
        self.court = CourtRoomService(services)
        self.roster = self.court.roster

    # ---- reading --------------------------------------------------------------------------

    async def thread(self, token: str, user: User) -> BenchThread:
        record, _ = await self.court._participant(token, user)
        return await self._thread(record)

    async def _thread(self, record: dict[str, Any]) -> BenchThread:
        now = get_utc_now()
        items = []
        for item in await self.roster.list_bench(record["id"]):
            if item.get("kind") == "question":
                item = {**item, "replying": get_live_turn(item, now)}
            items.append(to_bench_item(item))
        return BenchThread(items=items, ended_at=record.get("ended_at"))

    async def ai_material(self, token: str, user: User, item_id: str, kind: str) -> dict[str, Any]:
        """What the AI judge was given for a question: its prompt (kind "prompt") or the
        passages its search found ("passages"). Open to everyone in the hearing: the AI judge
        speaks for the court, not for a side."""
        record, _ = await self.court._participant(token, user)
        item = await self.roster.get_bench(record["id"], item_id)
        if item is None or not item.get("is_ai"):
            raise AppError(404, "question_not_found", "That AI judge question isn't in this hearing.")
        if item.get("kind") == "reply" and user.id not in (item.get("author_user_id"), record.get("lead_user_id")):
            # An advocate's AI reply is theirs, as an AI argument is: the Lead Judge may see it too.
            raise AppError(403, "not_your_reply", "Only the advocate and the Lead Judge can see this.")
        saved = await self.roster.get_argument_extra(record["id"], item_id, kind)
        if saved is None:
            raise AppError(404, f"{kind}_not_saved", f"The {kind} wasn't kept for this question.")
        return hide_brief(saved, user.id == item.get("author_user_id")) if kind == "prompt" else saved

    # ---- the bench asks -------------------------------------------------------------------

    async def ask(self, token: str, user: User, body: BenchQuestionCreate) -> BenchThread:
        """A judge's own question or comment (the Human judges window)."""
        record, me = await self._judge_in_running_hearing(token, user)
        item_id = body.id.hex
        if await self.roster.get_bench(record["id"], item_id) is None:
            to_name = self._check_addressee(record, body.to_name)
            item = self._new_item(me, user, kind="question", pane="human", text=body.text.strip(), to_name=to_name)
            await self._save(record["id"], item_id, item)
        return await self._thread(record)

    async def ask_ai(self, token: str, user: User, body: BenchAiQuestionCreate) -> BenchThread:
        """The AI judge puts a question (the AI judge window): posted at once as "writing", then
        filled in, from the case's documents (the pressing judge's Retrieval settings) and the
        hearing so far. Charged to the Lead Judge."""
        record, me, case, spec, billing = await self.court.ai_context(token, user, body.model_id)
        self._require_bench(me)
        item_id = body.id.hex
        if await self.roster.get_bench(record["id"], item_id) is not None:
            return await self._thread(record)
        to_name = self._check_addressee(record, body.to_name)
        item = self._new_item(me, user, kind="question", pane="ai", text="", to_name=to_name)
        item |= {"is_ai": True, "status": "writing", "model_label": spec.label, "has_prompt": True}
        await self._save(record["id"], item_id, item)
        try:
            arguments = await self.roster.list_arguments(record["id"])
            bench = await self.roster.list_bench(record["id"])
            addressee = f"{to_name}, counsel in the case" if to_name else "all counsel (any of them may answer)"
            made = await self.court.generate(
                record,
                case,
                user.id,
                spec,
                billing,
                query=f"{case.get('case_name', '')} questions for counsel. {self._latest(arguments, bench)}",
                prompt=COURT_TASK_PROMPT,
                inputs={
                    "system": COURT_BENCH_QUESTION_SYSTEM_PROMPT.format(name=me.name, addressee=addressee),
                    "transcript": build_hearing_transcript(arguments, bench),
                    "task": f"Now put the bench's next question to {addressee}.",
                },
                run_name="court_bench_question",
                thinking_level=body.thinking_level,
            )
            await self.roster.save_argument_extra(record["id"], item_id, "prompt", made.prompt)
            await self.roster.save_argument_extra(record["id"], item_id, "passages", made.passages)
            item |= {"status": "made", "text": made.text[: config.BENCH_TEXT_MAX_CHARS], "sources": made.sources}
        except Exception as error:
            item |= {"status": "failed", "error": describe_failure(error)}
            if not isinstance(error, AppError):
                logger.exception("AI judge question failed", extra={"fields": {"hearing_id": record["id"]}})
        await self._save(record["id"], item_id, item)
        return await self._thread(record)

    # ---- advocates reply, one at a time --------------------------------------------------

    async def take_turn(self, token: str, user: User, question_id: str) -> BenchThread:
        """Reply: the turn is yours if the question is open to you and nobody else holds it."""
        record, me = await self._advocate_in_running_hearing(token, user)
        question = await self._question(record, question_id)
        if question.get("to_name") and question["to_name"] != me.name:
            raise AppError(403, "not_for_you", f"This question is for {question['to_name']}.")
        now = get_utc_now()
        turn = get_live_turn(question, now)
        if turn and turn.get("user_id") != user.id:
            raise AppError(409, "someone_replying", f"{turn['name']} is replying. Wait until they finish.")
        replying = {
            "name": me.name,
            "user_id": user.id,
            "started_at": now,
            "ends_at": add_minutes_to(now, config.REPLY_TURN_MAX_MINUTES),
        }
        await self._save(record["id"], question_id, {**question, "replying": replying})
        return await self._thread(record)

    async def give_up_turn(self, token: str, user: User, question_id: str) -> BenchThread:
        record, _ = await self.court._participant(token, user)
        question = await self._question(record, question_id)
        turn = get_live_turn(question, get_utc_now())
        if turn and turn.get("user_id") == user.id:
            await self._save(record["id"], question_id, {**question, "replying": None})
        return await self._thread(record)

    async def reply(self, token: str, user: User, question_id: str, body: BenchReplyCreate) -> BenchThread:
        """Your reply, while you hold the turn; then the turn is free for the next advocate."""
        record, me = await self._advocate_in_running_hearing(token, user)
        item_id = body.id.hex
        if await self.roster.get_bench(record["id"], item_id) is not None:
            return await self._thread(record)
        question = await self._own_turn(record, question_id, user)
        item = self._new_item(me, user, kind="reply", pane=str(question.get("pane", "human")), text=body.text.strip())
        item["question_id"] = question_id
        await self._save(record["id"], item_id, item)
        await self._save(record["id"], question_id, {**question, "replying": None})
        hearing_hub.set_speaking(record["id"], me.name, None)  # the live words became this reply
        return await self._thread(record)

    async def reply_ai(self, token: str, user: User, question_id: str, body: BenchAiReplyCreate) -> BenchThread:
        """AI: the AI answers the question for you at once. It takes your turn (one advocate at
        a time, as Reply does), posts "writing" (everyone sees it), fills in the answer from the
        case's documents (your Retrieval settings) and the hearing so far, then frees the turn.
        Charged to the Lead Judge."""
        record, me, case, spec, billing = await self.court.ai_context(token, user, body.model_id)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates reply to the bench.")
        item_id = body.id.hex
        if await self.roster.get_bench(record["id"], item_id) is not None:
            return await self._thread(record)
        question = await self._question(record, question_id)
        if question.get("to_name") and question["to_name"] != me.name:
            raise AppError(403, "not_for_you", f"This question is for {question['to_name']}.")
        now = get_utc_now()
        turn = get_live_turn(question, now)
        if turn and turn.get("user_id") != user.id:
            raise AppError(409, "someone_replying", f"{turn['name']} is replying. Wait until they finish.")
        replying = {
            "name": me.name,
            "user_id": user.id,
            "started_at": now,
            "ends_at": add_minutes_to(now, config.REPLY_TURN_MAX_MINUTES),
        }
        await self._save(record["id"], question_id, {**question, "replying": replying})
        item = self._new_item(me, user, kind="reply", pane=str(question.get("pane", "human")), text="")
        item |= {
            "question_id": question_id,
            "is_ai": True,
            "status": "writing",
            "model_label": spec.label,
            "has_prompt": True,
        }
        await self._save(record["id"], item_id, item)
        voice = await self.court.voice_reader(record, me, billing, item_id)  # heard as it is written
        try:
            role, _ = COURT_ARGUE_DUTIES[me.side]
            brief = await self.court.brief_text(record["id"], user.id)
            arguments = await self.roster.list_arguments(record["id"])
            bench = await self.roster.list_bench(record["id"])
            made = await self.court.generate(
                record,
                case,
                user.id,
                spec,
                billing,
                query=str(question.get("text", "")),
                prompt=COURT_TASK_PROMPT,
                inputs={
                    "system": COURT_REPLY_SYSTEM_PROMPT.format(name=me.name, role=role),
                    "transcript": build_hearing_transcript(arguments, bench),
                    "task": f"The question to answer, from {question.get('author_name', 'the bench')}:\n"
                    f"<question>\n{question.get('text', '')}\n</question>\n\n"
                    f"COUNSEL'S POINTS (from {me.name}; private to them):\n"
                    f"<counsel_points>\n{brief or 'None given.'}\n</counsel_points>\n\n"
                    f"Now give {me.name}'s answer.",
                },
                run_name="court_reply",
                thinking_level=body.thinking_level,
                on_text=voice.feed if voice is not None else None,
            )
            if voice is not None:
                voice.finish(made.text[: config.BENCH_TEXT_MAX_CHARS])
            await self.roster.save_argument_extra(record["id"], item_id, "prompt", {**made.prompt, "brief": brief})
            await self.roster.save_argument_extra(record["id"], item_id, "passages", made.passages)
            item |= {"status": "made", "text": made.text[: config.BENCH_TEXT_MAX_CHARS], "sources": made.sources}
        except Exception as error:
            if voice is not None:
                voice.cancel()
            item |= {"status": "failed", "error": describe_failure(error)}
            if not isinstance(error, AppError):
                logger.exception("AI reply failed", extra={"fields": {"hearing_id": record["id"]}})
        await self._save(record["id"], item_id, item)
        latest = await self.roster.get_bench(record["id"], question_id) or question
        await self._save(record["id"], question_id, {**latest, "replying": None})  # the turn is free
        return await self._thread(record)

    async def draft_reply(self, token: str, user: User, question_id: str, body: AiDraftCreate) -> AiDraft:
        """AI: a reply drafted for you to check and edit (needs your turn). Charged to the Lead Judge."""
        record, me, case, spec, billing = await self.court.ai_context(token, user, body.model_id)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates reply to the bench.")
        question = await self._own_turn(record, question_id, user)
        role, _ = COURT_ARGUE_DUTIES[me.side]
        arguments = await self.roster.list_arguments(record["id"])
        bench = await self.roster.list_bench(record["id"])
        made = await self.court.generate(
            record,
            case,
            user.id,
            spec,
            billing,
            query=str(question.get("text", "")),
            prompt=COURT_TASK_PROMPT,
            inputs={
                "system": COURT_REPLY_SYSTEM_PROMPT.format(name=me.name, role=role),
                "transcript": build_hearing_transcript(arguments, bench),
                "task": f"The question to answer, from {question.get('author_name', 'the bench')}:\n"
                f"<question>\n{question.get('text', '')}\n</question>\n\nDraft {me.name}'s reply.",
            },
            run_name="court_reply_draft",
        )
        return AiDraft.model_validate(
            {"text": made.text[: config.BENCH_TEXT_MAX_CHARS], "model_label": made.model_label, "sources": made.sources}
        )

    # ---- a judge's order ------------------------------------------------------------------

    async def draft_order(self, token: str, user: User, body: AiDraftCreate) -> AiDraft:
        """AI: the order of the day drafted for a judge to check and edit, then save in Order."""
        record, me, case, spec, billing = await self.court.ai_context(token, user, body.model_id)
        self._require_bench(me)
        arguments = await self.roster.list_arguments(record["id"])
        bench = await self.roster.list_bench(record["id"])
        made = await self.court.generate(
            record,
            case,
            user.id,
            spec,
            billing,
            query=f"{case.get('case_name', '')} order directions. {self._latest(arguments, bench)}",
            prompt=COURT_TASK_PROMPT,
            inputs={
                "system": COURT_ORDER_SYSTEM_PROMPT.format(name=me.name),
                "transcript": build_hearing_transcript(arguments, bench),
                "task": "Now draft today's order.",
            },
            run_name="court_order_draft",
        )
        return AiDraft.model_validate(
            {"text": made.text[: config.ARGUMENT_MAX_CHARS], "model_label": made.model_label, "sources": made.sources}
        )

    # ---- helpers --------------------------------------------------------------------------

    @staticmethod
    def _require_bench(me: Participant) -> None:
        if me.side != "bench":
            raise AppError(403, "bench_only", "Only the bench can do this.")

    async def _judge_in_running_hearing(self, token: str, user: User) -> tuple[dict[str, Any], Participant]:
        record, me = await self.court._participant(token, user)
        self._require_bench(me)
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing.")
        return record, me

    async def _advocate_in_running_hearing(self, token: str, user: User) -> tuple[dict[str, Any], Participant]:
        record, me = await self.court._participant(token, user)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates reply to the bench.")
        if record.get("ended_at"):
            raise AppError(409, "hearing_ended", "The Lead Judge has ended this hearing.")
        return record, me

    async def _question(self, record: dict[str, Any], question_id: str) -> dict[str, Any]:
        question = await self.roster.get_bench(record["id"], question_id)
        if question is None or question.get("kind") != "question" or question.get("status", "made") != "made":
            raise AppError(404, "question_not_found", "That question isn't in this hearing.")
        return question

    async def _own_turn(self, record: dict[str, Any], question_id: str, user: User) -> dict[str, Any]:
        question = await self._question(record, question_id)
        turn = get_live_turn(question, get_utc_now())
        if not turn or turn.get("user_id") != user.id:
            raise AppError(
                409, "not_your_turn", "Press Reply first: one advocate replies at a time (or your turn ran out)."
            )
        return question

    @staticmethod
    def _check_addressee(record: dict[str, Any], to_name: str | None) -> str | None:
        if not to_name:
            return None
        advocates = [*record.get("petitioner_advocates", []), *record.get("respondent_advocates", [])]
        if to_name not in advocates:
            raise AppError(422, "not_an_advocate", f"{to_name} isn't an advocate in this case.")
        return to_name

    @staticmethod
    def _new_item(
        me: Participant, user: User, *, kind: str, pane: str, text: str, to_name: str | None = None
    ) -> dict[str, Any]:
        return {
            "kind": kind,
            "pane": pane,
            "author_name": me.name,
            "author_side": me.side,
            "author_user_id": user.id,
            "text": text,
            "created_at": get_utc_now(),
            "is_ai": False,
            "status": "made",
            "to_name": to_name,
            "replying": None,
        }

    @staticmethod
    def _latest(arguments: list[dict[str, Any]], bench: list[dict[str, Any]]) -> str:
        said = [str(item.get("text", "")) for item in [*arguments, *bench] if item.get("status", "made") == "made"]
        return " ".join(said)[-config.AI_ARGUMENT_QUERY_MAX_CHARS :]

    async def _save(self, hearing_id: str, item_id: str, item: dict[str, Any]) -> None:
        stored = {key: value for key, value in item.items() if key != "id"}
        await self.roster.save_bench(hearing_id, item_id, stored)
        hearing_hub.publish(
            hearing_id, {"type": "bench", "item": to_bench_item({**stored, "id": item_id}).model_dump()}
        )


def describe_failure(error: BaseException) -> str:
    detail = error.detail if isinstance(error, AppError) else None
    return str(detail["message"]) if isinstance(detail, dict) else "The AI couldn't do this. Try again."
