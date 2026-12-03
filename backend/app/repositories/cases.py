from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository


class CaseRepository(Repository):
    """Cases are shared by every allowed user of the app."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_CASES)

    async def get(self, case_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(case_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def list_all(self) -> list[dict[str, Any]]:
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._collection().stream()]

    async def save(self, case_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(case_id).set(data, merge=True)
