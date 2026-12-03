from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository, build_eq_filter


class AnalysisRepository(Repository):
    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_ANALYSES)

    async def list_for(self, user_id: str, case_id: str, judgement_filename: str) -> list[dict[str, Any]]:
        """Equality filters only, so no composite index is needed; sorted in memory (a handful per judgement)."""
        query = (
            self._collection()
            .where(filter=build_eq_filter("user_id", user_id))
            .where(filter=build_eq_filter("case_id", case_id))
            .where(filter=build_eq_filter("judgement_filename", judgement_filename))
        )
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
        records.sort(key=lambda r: r.get("created_at") or "", reverse=True)
        return records

    async def get(self, analysis_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(analysis_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def create(self, analysis_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(analysis_id).set(data)

    async def delete(self, analysis_id: str) -> None:
        await self._collection().document(analysis_id).delete()
