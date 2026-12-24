"""Court Room -> Witness: add, edit and remove a case's witnesses."""

from __future__ import annotations

from typing import Any

from app.core.errors import AppError
from app.repositories.base import get_utc_now
from app.repositories.cases import CaseRepository
from app.repositories.states import StateRepository
from app.repositories.witnesses import WitnessRepository
from app.schemas.witnesses import WitnessCreate, WitnessRead
from app.services.states import StateService


def to_witness_read(record: dict[str, Any]) -> WitnessRead:
    return WitnessRead.model_validate({key: value for key, value in record.items() if value is not None})


def to_record(body: WitnessCreate) -> dict[str, Any]:
    data = body.model_dump(mode="json")
    data["hearings"] = sorted(data["hearings"], key=lambda hearing: (hearing["date"], hearing["time"]))
    return data


class WitnessService:
    def __init__(self, repo: WitnessRepository, cases: CaseRepository, states: StateRepository) -> None:
        self.repo = repo
        self.cases = cases
        self.states = states

    async def _check(self, case_id: str, body: WitnessCreate | None = None) -> None:
        if await self.cases.get(case_id) is None:
            raise AppError(404, "case_not_found", "Case not found.")
        if body and body.state and body.state not in await StateService(self.states).get_names():
            raise AppError(422, "state_not_listed", f"'{body.state}' isn't in Master -> States.")

    async def list_witnesses(self, case_id: str) -> list[WitnessRead]:
        await self._check(case_id)
        return [to_witness_read(record) for record in await self.repo.list_all(case_id)]

    async def add_witness(self, case_id: str, body: WitnessCreate, by: str | None) -> WitnessRead:
        await self._check(case_id, body)
        now = get_utc_now()
        data = {**to_record(body), "created_at": now, "updated_at": now, "updated_by": by}
        witness_id = await self.repo.add(case_id, data)
        return to_witness_read({**data, "id": witness_id})

    async def update_witness(self, case_id: str, witness_id: str, body: WitnessCreate, by: str | None) -> WitnessRead:
        await self._check(case_id, body)
        existing = await self.repo.get(case_id, witness_id)
        if existing is None:
            raise AppError(404, "witness_not_found", "Witness not found.")
        data = {
            **to_record(body),
            "created_at": existing.get("created_at"),
            "updated_at": get_utc_now(),
            "updated_by": by,
        }
        await self.repo.save(case_id, witness_id, data)
        return to_witness_read({**data, "id": witness_id})

    async def delete_witness(self, case_id: str, witness_id: str) -> None:
        await self._check(case_id)
        if not await self.repo.delete(case_id, witness_id):
            raise AppError(404, "witness_not_found", "Witness not found.")
