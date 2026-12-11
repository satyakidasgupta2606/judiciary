"""Roster: schedule, reschedule (keeping the earlier date) and delete hearings."""

from __future__ import annotations

import datetime as dt
from typing import Any

from app.core.errors import AppError
from app.repositories.base import get_utc_now
from app.repositories.cases import CaseRepository
from app.repositories.judges import JudgeRepository
from app.repositories.roster import RosterRepository
from app.schemas.cases import CaseRead
from app.schemas.roster import HearingCreate, HearingRead, HearingReschedule, HearingUpdate


def to_hearing_read(record: dict[str, Any]) -> HearingRead:
    return HearingRead.model_validate({key: value for key, value in record.items() if value is not None})


def _not_found() -> AppError:
    return AppError(404, "hearing_not_found", "Hearing not found. It may have been deleted.")


class RosterService:
    def __init__(self, repo: RosterRepository, judges: JudgeRepository, cases: CaseRepository) -> None:
        self.repo = repo
        self.judges = judges
        self.cases = cases

    async def list_month(self, month: str) -> list[HearingRead]:
        return await self._to_reads(await self.repo.list_where("month", month))

    async def list_day(self, day: dt.date) -> list[HearingRead]:
        return await self._to_reads(await self.repo.list_where("hearing_date", day.isoformat()))

    async def list_case(self, case_id: str) -> list[HearingRead]:
        """Every hearing of one case, on any date: those scheduled from the saved case, and
        any typed in before cases were picked whose case number matches it."""
        found = {record["id"]: record for record in await self.repo.list_where("case_id", case_id)}
        case = await self.cases.get(case_id)
        if case and case.get("case_number"):
            for record in await self.repo.list_where("case_no", str(case["case_number"])):
                found.setdefault(record["id"], record)
        ordered = sorted(found.values(), key=lambda r: (r.get("hearing_date", ""), r.get("start_time", "")))
        return await self._to_reads(ordered)

    async def _to_reads(self, records: list[dict[str, Any]]) -> list[HearingRead]:
        """Hearings rescheduled before the earlier time was kept on them take it from the
        earlier hearing (once per list; nothing is written)."""
        for record in records:
            earlier_id = record.get("rescheduled_from_id")
            if earlier_id and not record.get("rescheduled_from_time"):
                earlier = await self.repo.get(earlier_id)
                record["rescheduled_from_time"] = earlier.get("start_time") if earlier else None
        return [to_hearing_read(record) for record in records]

    async def _case(self, case_id: str) -> CaseRead:
        record = await self.cases.get(case_id)
        if record is None:
            raise AppError(422, "unknown_case", "Pick the case from the saved cases.")
        return CaseRead.model_validate({**record, "id": case_id})

    async def _bench(self, judge_ids: list[str], court: str, lead_id: str | None) -> list[dict[str, Any]]:
        """The judges by id, with their names, the Lead Judge first and then in the order picked;
        every one must be in the master and, when the case names its court, sit in that court."""
        bench: list[dict[str, Any]] = []
        for judge_id in judge_ids:
            judge = await self.judges.get(judge_id)
            if judge is None:
                raise AppError(422, "unknown_judge", "Pick the judges from Master -> Judges.")
            if court and judge.get("court") != court:
                raise AppError(422, "judge_not_in_court", f"{judge.get('name', 'A judge')} isn't a {court} judge.")
            bench.append({"id": judge_id, "name": str(judge.get("name", "")), "is_lead": judge_id == lead_id})
        return sorted(bench, key=lambda judge: not judge["is_lead"])  # stable: the rest keep their order

    async def schedule(self, body: HearingCreate, added_by: str | None) -> HearingRead:
        case = await self._case(body.case_id)
        record: dict[str, Any] = {
            **body.model_dump(mode="json", exclude={"judge_ids", "lead_judge_id"}),
            "case_no": case.case_number,
            "court": case.court,
            "petitioner_advocates": [lawyer.name for lawyer in case.petitioner_lawyers if lawyer.is_active],
            "respondent_advocates": [lawyer.name for lawyer in case.respondent_lawyers if lawyer.is_active],
            "month": body.hearing_date.isoformat()[:7],
            "judges": await self._bench(body.judge_ids, case.court, body.lead_judge_id),
            "status": "scheduled",
            "created_at": get_utc_now(),
            "created_by": added_by,
        }
        hearing_id = await self.repo.add(record)
        return to_hearing_read({**record, "id": hearing_id})

    async def update(self, hearing_id: str, body: HearingUpdate, by: str | None) -> HearingRead:
        """Court no, time on the same date, duration, bench and cause list. A hearing scheduled
        from a saved case takes the case's court and advocates afresh."""
        record = await self.repo.get(hearing_id)
        if record is None:
            raise _not_found()
        if record.get("status") == "rescheduled":
            raise AppError(409, "already_rescheduled", "A rescheduled hearing can't be edited; edit its new date.")
        fields: dict[str, Any] = body.model_dump(mode="json", exclude={"judge_ids", "lead_judge_id"})
        court = str(record.get("court") or "")
        if case_id := record.get("case_id"):
            case_record = await self.cases.get(case_id)
            if case_record is not None:
                case = CaseRead.model_validate({**case_record, "id": case_id})
                court = case.court
                fields |= {
                    "case_no": case.case_number,
                    "court": case.court,
                    "petitioner_advocates": [lawyer.name for lawyer in case.petitioner_lawyers if lawyer.is_active],
                    "respondent_advocates": [lawyer.name for lawyer in case.respondent_lawyers if lawyer.is_active],
                }
        fields |= {
            "judges": await self._bench(body.judge_ids, court, body.lead_judge_id),
            "updated_at": get_utc_now(),
            "updated_by": by,
        }
        await self.repo.save(hearing_id, fields)
        [saved] = await self._to_reads([{**record, **fields, "id": hearing_id}])
        return saved

    async def reschedule(self, hearing_id: str, body: HearingReschedule, by: str | None) -> HearingRead:
        """A new hearing on the new date; the earlier one stays on its date, marked rescheduled."""
        earlier = await self.repo.get(hearing_id)
        if earlier is None:
            raise _not_found()
        if earlier.get("status") == "rescheduled":
            raise AppError(409, "already_rescheduled", "This hearing has already been rescheduled.")
        new_date = body.hearing_date.isoformat()
        if (new_date, body.start_time) == (earlier.get("hearing_date"), earlier.get("start_time")):
            raise AppError(422, "same_date", "Pick a different date or time to reschedule.")
        reason = body.reason.strip()
        carried: dict[str, Any] = {
            key: earlier[key]
            for key in (
                "case_id",
                "case_no",
                "court",
                "petitioner_advocates",
                "respondent_advocates",
                "court_no",
                "duration_minutes",
                "judges",
                "causelist_type",
            )
            if key in earlier
        }
        record: dict[str, Any] = {
            **carried,
            "hearing_date": new_date,
            "start_time": body.start_time,
            "month": new_date[:7],
            "status": "scheduled",
            "rescheduled_from_id": hearing_id,
            "rescheduled_from_date": earlier.get("hearing_date"),
            "rescheduled_from_time": earlier.get("start_time"),
            "reschedule_reason": reason,
            "created_at": get_utc_now(),
            "created_by": by,
        }
        new_id = await self.repo.add(record)
        await self.repo.save(
            hearing_id,
            {
                "status": "rescheduled",
                "rescheduled_to_id": new_id,
                "rescheduled_to_date": new_date,
                "rescheduled_to_time": body.start_time,
                "reschedule_reason": reason,
                "updated_at": get_utc_now(),
                "updated_by": by,
            },
        )
        return to_hearing_read({**record, "id": new_id})

    async def delete(self, hearing_id: str) -> None:
        """Removes one hearing. Hearings it was moved from or to stay, with the link cleared."""
        record = await self.repo.get(hearing_id)
        if record is None:
            raise _not_found()
        if earlier_id := record.get("rescheduled_from_id"):
            await self.repo.save(
                earlier_id, {"rescheduled_to_id": None, "rescheduled_to_date": None, "rescheduled_to_time": None}
            )
        if later_id := record.get("rescheduled_to_id"):
            await self.repo.save(
                later_id, {"rescheduled_from_id": None, "rescheduled_from_date": None, "rescheduled_from_time": None}
            )
        await self.repo.delete(hearing_id)
