"""Master -> States: the State dropdown of Master -> Advocates."""

from __future__ import annotations

from app import config
from app.core.errors import AppError
from app.domain.paths import build_slug
from app.repositories.base import get_utc_now
from app.repositories.states import StateRepository
from app.schemas.states import StateCreate, StateRead


class StateService:
    def __init__(self, repo: StateRepository) -> None:
        self.repo = repo

    async def list_states(self) -> list[StateRead]:
        return [StateRead(id=record["id"], name=record["name"]) for record in await self.repo.list_all()]

    async def get_names(self) -> set[str]:
        return {record["name"] for record in await self.repo.list_all()}

    async def add_state(self, body: StateCreate) -> StateRead:
        await self.repo.list_all()  # seed first, so the defaults aren't skipped later
        state_id = build_slug(body.name)[: config.STATE_NAME_MAX_CHARS].strip("-")
        if not state_id:
            raise AppError(422, "invalid_state_name", "The name needs at least one letter or digit.")
        if not await self.repo.create(state_id, {"name": body.name, "created_at": get_utc_now()}):
            raise AppError(409, "state_exists", f"'{body.name}' is already in the list.")
        return StateRead(id=state_id, name=body.name)

    async def delete_state(self, state_id: str) -> None:
        """Advocates whose address names this state keep it."""
        if not await self.repo.delete(state_id):
            raise AppError(404, "state_not_found", "State not found.")
