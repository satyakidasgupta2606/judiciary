from __future__ import annotations

from typing import Any

from google.api_core.exceptions import AlreadyExists

from app import config
from app.repositories.base import Repository
from app.repositories.list_cache import drop_cached, get_cached, put_cached


class LawyerRepository(Repository):
    """Master -> Advocates, shared by every user. The id is the name's slug when added, so
    two spellings that differ only in case or punctuation are one advocate."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_LAWYERS)

    async def list_all(self) -> list[dict[str, Any]]:
        cached = get_cached(self.db, config.COLLECTION_LAWYERS)
        if cached is not None:
            return cached
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._collection().stream()]
        records = sorted(records, key=lambda record: str(record.get("name", "")).lower())
        put_cached(self.db, config.COLLECTION_LAWYERS, records)
        return records

    async def create(self, lawyer_id: str, data: dict[str, Any]) -> bool:
        """False if a lawyer with this id already exists."""
        try:
            await self._collection().document(lawyer_id).create(data)
            drop_cached(self.db, config.COLLECTION_LAWYERS)
        except AlreadyExists:
            return False
        return True

    async def get(self, lawyer_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(lawyer_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def save(self, lawyer_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(lawyer_id).set(data, merge=True)
        drop_cached(self.db, config.COLLECTION_LAWYERS)

    async def delete(self, lawyer_id: str) -> bool:
        reference = self._collection().document(lawyer_id)
        if not (await reference.get()).exists:
            return False
        await reference.delete()
        drop_cached(self.db, config.COLLECTION_LAWYERS)
        return True
