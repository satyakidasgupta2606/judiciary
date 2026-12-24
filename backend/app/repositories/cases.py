from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository
from app.repositories.list_cache import drop_cached_docs, get_cached_doc, put_cached_doc


class CaseRepository(Repository):
    """Cases are shared by every allowed user of the app."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_CASES)

    async def get(self, case_id: str) -> dict[str, Any] | None:
        """One case (kept briefly: the hearing page asks for it on every request)."""
        is_found, record = get_cached_doc(self.db, config.COLLECTION_CASES, case_id)
        if is_found:
            return record
        snapshot = await self._collection().document(case_id).get()
        record = {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None
        put_cached_doc(self.db, config.COLLECTION_CASES, case_id, record)
        return record

    async def list_all(self) -> list[dict[str, Any]]:
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._collection().stream()]

    async def save(self, case_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(case_id).set(data, merge=True)
        drop_cached_docs(self.db, config.COLLECTION_CASES)
