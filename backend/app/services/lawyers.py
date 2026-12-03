"""Master -> Advocates: names and contact details; the names fill a case's lawyer dropdowns."""

from __future__ import annotations

from typing import Any

from app import config
from app.core.errors import AppError
from app.domain.paths import build_slug
from app.repositories.base import get_utc_now
from app.repositories.lawyers import LawyerRepository
from app.repositories.states import StateRepository
from app.schemas.lawyers import LawyerCreate, LawyerRead, LawyerUpdate
from app.services.states import StateService


def build_lawyer_id(name: str) -> str:
    lawyer_id = build_slug(name)[: config.LAWYER_ID_MAX_CHARS].strip("-")
    if not lawyer_id:
        raise AppError(422, "invalid_lawyer_name", "The name needs at least one letter or digit.")
    return lawyer_id


def to_lawyer_read(record: dict[str, Any]) -> LawyerRead:
    return LawyerRead.model_validate({key: value for key, value in record.items() if value is not None})


class LawyerService:
    def __init__(self, repo: LawyerRepository, states: StateRepository | None = None) -> None:
        self.repo = repo
        self.states = states

    async def _check_state(self, state: str) -> None:
        """A state, when given, comes from Master -> States."""
        if state and self.states is not None and state not in await StateService(self.states).get_names():
            raise AppError(422, "state_not_listed", f"'{state}' isn't in Master -> States.")

    async def list_lawyers(self) -> list[LawyerRead]:
        return [to_lawyer_read(record) for record in await self.repo.list_all()]

    async def get_names(self) -> set[str]:
        return {record["name"] for record in await self.repo.list_all()}

    async def add_lawyer(self, body: LawyerCreate, added_by: str | None) -> LawyerRead:
        await self._check_state(body.state)
        lawyer_id = build_lawyer_id(body.name)
        record = {**body.model_dump(), "created_at": get_utc_now(), "created_by": added_by}
        if not await self.repo.create(lawyer_id, record):
            raise AppError(409, "lawyer_exists", f"'{body.name}' is already in the list.")
        return to_lawyer_read({**record, "id": lawyer_id})

    async def update_lawyer(self, lawyer_id: str, body: LawyerUpdate, updated_by: str | None) -> LawyerRead:
        """Cases that already list this advocate keep the name they were saved with."""
        if await self.repo.get(lawyer_id) is None:
            raise AppError(404, "lawyer_not_found", "Advocate not found.")
        await self._check_state(body.state)
        name_key = build_lawyer_id(body.name)
        for other in await self.repo.list_all():
            if other["id"] != lawyer_id and build_lawyer_id(str(other.get("name", ""))) == name_key:
                raise AppError(409, "lawyer_exists", f"'{body.name}' is already in the list.")
        await self.repo.save(lawyer_id, {**body.model_dump(), "updated_at": get_utc_now(), "updated_by": updated_by})
        saved = await self.repo.get(lawyer_id)
        assert saved is not None
        return to_lawyer_read(saved)

    async def delete_lawyer(self, lawyer_id: str) -> None:
        """Removes the name from the dropdowns only: cases that list it keep it."""
        if not await self.repo.delete(lawyer_id):
            raise AppError(404, "lawyer_not_found", "Advocate not found.")
