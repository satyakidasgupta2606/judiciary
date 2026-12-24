"""The human advocate's own notes for their next turn ("Points for the Human"): private to them,
saved as they type; after each argument they make, the AI can review it against the case
documents and the hearing and add to, or tweak, those notes (each change marked AI, with undo)."""

from __future__ import annotations

from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import User
from app.infra.container import Services
from app.llm.prompts import COURT_ARGUE_DUTIES, COURT_REVIEW_SYSTEM_PROMPT, COURT_TASK_PROMPT
from app.repositories.base import get_utc_now
from app.repositories.roster import RosterRepository
from app.schemas.court_room import HumanPointsRead, HumanPointsReview, HumanPointsUpdate
from app.services.court_room import CourtRoomService, build_transcript, format_bench_transcript


class HumanPointsService:
    def __init__(self, services: Services) -> None:
        self.court = CourtRoomService(services)
        self.roster = RosterRepository(services.db)

    async def _advocate(self, token: str, user: User) -> dict[str, Any]:
        record, me = await self.court.participant(token, user)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates keep points for their arguments.")
        return record

    async def get(self, token: str, user: User) -> HumanPointsRead:
        record = await self._advocate(token, user)
        return HumanPointsRead.model_validate(await self.roster.get_human_points(record["id"], user.id) or {})

    async def save(self, token: str, user: User, body: HumanPointsUpdate) -> HumanPointsRead:
        """Saved as typed (an AI update's undo stays available until the next one)."""
        record = await self._advocate(token, user)
        saved = await self.roster.get_human_points(record["id"], user.id) or {}
        data = {**saved, "text": body.text.strip(), "updated_at": get_utc_now()}
        await self.roster.save_human_points(record["id"], user.id, data)
        return HumanPointsRead.model_validate(data)

    async def review(self, token: str, user: User, body: HumanPointsReview) -> HumanPointsRead:
        """The AI reviews your latest argument (made in your own words) and rewrites your notes:
        yours kept, new ones and tweaks marked AI. Charged to the Lead Judge."""
        record, me, case, spec, billing = await self.court.ai_context(token, user, body.model_id)
        if me.side == "bench":
            raise AppError(403, "advocates_only", "Only advocates keep points for their arguments.")
        arguments = await self.roster.list_arguments(record["id"])
        mine = [
            item
            for item in arguments
            if item.get("author_user_id") == user.id and not item.get("is_ai") and item.get("status", "made") == "made"
        ]
        if not mine:
            raise AppError(409, "no_argument_yet", "Make an argument first: the AI reviews your latest one.")
        latest = str(mine[-1].get("text", ""))
        saved = await self.roster.get_human_points(record["id"], user.id) or {}
        current = str(saved.get("text", "")).strip()
        role, _ = COURT_ARGUE_DUTIES[me.side]
        bench_items = await self.roster.list_bench(record["id"])
        made = await self.court.generate(
            record,
            case,
            user.id,
            spec,
            billing,
            query=latest[-config.AI_ARGUMENT_QUERY_MAX_CHARS :],
            prompt=COURT_TASK_PROMPT,
            inputs={
                "system": COURT_REVIEW_SYSTEM_PROMPT.format(name=me.name, role=role),
                "transcript": build_transcript(arguments, config.AI_ARGUMENT_TRANSCRIPT_MAX_CHARS)
                + format_bench_transcript(bench_items),
                "task": f"{me.name}'S LATEST ARGUMENT (their own words):\n<arguments>\n{latest}\n</arguments>\n\n"
                f"{me.name}'S NOTES NOW:\n<notes>\n{current or 'None yet.'}\n</notes>\n\n"
                f"Now write {me.name}'s updated notes.",
            },
            run_name="court_review",
            thinking_level=body.thinking_level,
        )
        # The review's prompt and passages, for Prompt and Passages in your box (the latest only).
        review_id = review_material_id(user.id)
        await self.roster.save_argument_extra(record["id"], review_id, "prompt", made.prompt)
        await self.roster.save_argument_extra(record["id"], review_id, "passages", made.passages)
        data = {
            "text": made.text.strip()[: config.HUMAN_POINTS_MAX_CHARS],
            "updated_at": get_utc_now(),
            "reviewed_at": get_utc_now(),
            "previous_text": current,
            "model_label": made.model_label,
            "has_review_prompt": True,
        }
        await self.roster.save_human_points(record["id"], user.id, data)
        return HumanPointsRead.model_validate(data)

    async def review_material(self, token: str, user: User, kind: str) -> dict[str, Any]:
        """The prompt (kind "prompt") or passages ("passages") of the AI's last review of your
        points: yours alone."""
        record = await self._advocate(token, user)
        saved = await self.roster.get_argument_extra(record["id"], review_material_id(user.id), kind)
        if saved is None:
            raise AppError(404, "review_not_kept", "Press Review with AI first: this shows what the AI was given.")
        return saved


def review_material_id(user_id: str) -> str:
    """Where an advocate's latest review keeps its prompt and passages (beside the AI arguments')."""
    return f"review-{user_id}"
