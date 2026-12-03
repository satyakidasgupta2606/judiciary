"""The charges schedule: one Firestore document under app_settings."""

from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository


class ChargesRepository(Repository):
    def _document(self) -> Any:
        return self.db.collection(config.COLLECTION_APP_SETTINGS).document(config.CHARGES_DOCUMENT_ID)

    async def get(self) -> dict[str, Any] | None:
        snapshot = await self._document().get()
        return snapshot.to_dict() if snapshot.exists else None

    async def save(self, record: dict[str, Any]) -> None:
        await self._document().set(record)
