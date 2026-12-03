from __future__ import annotations

from typing import Any

from google.api_core.exceptions import AlreadyExists

from app import config
from app.repositories.base import Repository, build_eq_filter


class JobRepository(Repository):
    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_JOBS)

    async def create(self, job_id: str, data: dict[str, Any]) -> bool:
        """False if a job with this id already exists (idempotent retry)."""
        try:
            await self._collection().document(job_id).create(data)
        except AlreadyExists:
            return False
        return True

    async def get(self, job_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(job_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def update(self, job_id: str, fields: dict[str, Any]) -> None:
        await self._collection().document(job_id).set(fields, merge=True)

    async def list_for_case(self, user_id: str, case_id: str) -> list[dict[str, Any]]:
        query = (
            self._collection()
            .where(filter=build_eq_filter("user_id", user_id))
            .where(filter=build_eq_filter("case_id", case_id))
            .limit(config.JOB_LIST_MAX_COUNT)
        )
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
