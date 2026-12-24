from __future__ import annotations

import uuid
from typing import Any

from app import config
from app.repositories.base import Repository


class WitnessRepository(Repository):
    """A case's witnesses (Court Room -> Witness), in cases/{case_id}/witnesses."""

    def _collection(self, case_id: str) -> Any:
        return self.db.collection(config.COLLECTION_CASES).document(case_id).collection(config.WITNESS_SUBCOLLECTION)

    async def list_all(self, case_id: str) -> list[dict[str, Any]]:
        records = [
            {**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._collection(case_id).stream()
        ]
        return sorted(records, key=lambda record: str(record.get("name", "")).lower())

    async def get(self, case_id: str, witness_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection(case_id).document(witness_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def add(self, case_id: str, data: dict[str, Any]) -> str:
        witness_id = uuid.uuid4().hex
        await self._collection(case_id).document(witness_id).set(data)
        return witness_id

    async def save(self, case_id: str, witness_id: str, data: dict[str, Any]) -> None:
        await self._collection(case_id).document(witness_id).set(data)

    async def delete(self, case_id: str, witness_id: str) -> bool:
        reference = self._collection(case_id).document(witness_id)
        if not (await reference.get()).exists:
            return False
        await reference.delete()
        return True
