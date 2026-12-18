from __future__ import annotations

from typing import Any

from google.api_core.exceptions import AlreadyExists

from app import config
from app.repositories.base import Repository
from app.repositories.list_cache import drop_cached, get_cached, put_cached


class JudgeRepository(Repository):
    """Master -> Judges. The id comes from the name and court when added."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_JUDGES)

    async def list_all(self) -> list[dict[str, Any]]:
        cached = get_cached(self.db, config.COLLECTION_JUDGES)
        if cached is not None:
            return cached
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._collection().stream()]
        records = sorted(records, key=lambda record: str(record.get("name", "")).lower())
        put_cached(self.db, config.COLLECTION_JUDGES, records)
        return records

    async def get(self, judge_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(judge_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def create(self, judge_id: str, data: dict[str, Any]) -> bool:
        try:
            await self._collection().document(judge_id).create(data)
            drop_cached(self.db, config.COLLECTION_JUDGES)
        except AlreadyExists:
            return False
        return True

    async def save(self, judge_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(judge_id).set(data, merge=True)
        drop_cached(self.db, config.COLLECTION_JUDGES)

    async def delete(self, judge_id: str) -> bool:
        reference = self._collection().document(judge_id)
        if not (await reference.get()).exists:
            return False
        await reference.delete()
        drop_cached(self.db, config.COLLECTION_JUDGES)
        return True
