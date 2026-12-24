from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository, build_eq_filter


class WritPetitionRepository(Repository):
    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_WRIT_PETITIONS)

    async def list_for_case(self, case_id: str) -> list[dict[str, Any]]:
        """One equality filter (no composite index); newest first, sorted in memory."""
        query = self._collection().where(filter=build_eq_filter("case_id", case_id))
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
        records.sort(key=lambda record: record.get("created_at") or "", reverse=True)
        return records

    async def get(self, petition_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(petition_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def create(self, petition_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(petition_id).set(data)

    async def delete(self, petition_id: str) -> None:
        await self._collection().document(petition_id).delete()
