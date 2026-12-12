from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository, build_eq_filter


class DocumentRepository(Repository):
    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_DOCUMENTS)

    async def list_for_case(self, case_id: str, category: str) -> list[dict[str, Any]]:
        query = (
            self._collection()
            .where(filter=build_eq_filter("case_id", case_id))
            .where(filter=build_eq_filter("category", category))
            .limit(config.DOCUMENT_LIST_MAX_COUNT)
        )
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
        records.sort(key=lambda r: r.get("uploaded_at") or "", reverse=True)
        return records

    async def get(self, document_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(document_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def save(self, document_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(document_id).set(data, merge=True)

    async def update(self, document_id: str, fields: dict[str, Any]) -> None:
        await self._collection().document(document_id).set(fields, merge=True)

    async def delete(self, document_id: str) -> None:
        await self._collection().document(document_id).delete()

    async def fail_unfinished_embeddings(self, message: str) -> int:
        """Mark documents left 'queued' or 'embedding' as failed. Run at startup: embedding jobs
        run inside the API process, so none survive a restart, and a document left 'embedding'
        would keep its Embed button disabled. Returns how many were reset."""
        count = 0
        for status in ("queued", "embedding"):
            query = self._collection().where(filter=build_eq_filter("embedding_status", status))
            async for snapshot in query.stream():
                await snapshot.reference.set({"embedding_status": "failed", "embedding_error": message}, merge=True)
                count += 1
        # Cleaning runs in the API process too: one left 'cleaning' is tried again from the
        # scanner icon (the pages it read are kept).
        query = self._collection().where(filter=build_eq_filter("cleaning_status", "cleaning"))
        async for snapshot in query.stream():
            await snapshot.reference.set(
                {"cleaning_status": "not_done", "cleaning_error": config.INTERRUPTED_CLEANING_MESSAGE}, merge=True
            )
            count += 1
        return count
