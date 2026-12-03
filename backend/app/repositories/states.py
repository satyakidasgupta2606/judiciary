from __future__ import annotations

from typing import Any

from google.api_core.exceptions import AlreadyExists

from app import config
from app.domain.paths import build_slug
from app.repositories.base import Repository, get_utc_now


class StateRepository(Repository):
    """Master -> States. An empty list is filled with India's states and union territories
    (config.DEFAULT_STATES) the first time it is read."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_STATES)

    async def _read_all(self) -> list[dict[str, Any]]:
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._collection().stream()]

    async def list_all(self) -> list[dict[str, Any]]:
        records = await self._read_all()
        if not records:
            for name in config.DEFAULT_STATES:
                await self.create(build_slug(name), {"name": name, "created_at": get_utc_now()})
            records = await self._read_all()
        return sorted(records, key=lambda record: str(record.get("name", "")).lower())

    async def create(self, state_id: str, data: dict[str, Any]) -> bool:
        try:
            await self._collection().document(state_id).create(data)
        except AlreadyExists:
            return False
        return True

    async def delete(self, state_id: str) -> bool:
        reference = self._collection().document(state_id)
        if not (await reference.get()).exists:
            return False
        await reference.delete()
        return True
