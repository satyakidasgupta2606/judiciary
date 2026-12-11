from __future__ import annotations

import uuid
from typing import Any

from app import config
from app.repositories.base import Repository, build_eq_filter


class RosterRepository(Repository):
    """Hearings, each stored with its month (YYYY-MM) so a month loads with one equality filter."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_ROSTER)

    async def list_where(self, field: str, value: str) -> list[dict[str, Any]]:
        query = self._collection().where(filter=build_eq_filter(field, value))
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
        return sorted(
            records, key=lambda r: (r.get("hearing_date", ""), r.get("start_time", ""), r.get("court_no", ""))
        )

    async def get(self, hearing_id: str) -> dict[str, Any] | None:
        snapshot = await self._collection().document(hearing_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def add(self, data: dict[str, Any]) -> str:
        hearing_id = uuid.uuid4().hex
        await self._collection().document(hearing_id).set(data)
        return hearing_id

    async def save(self, hearing_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(hearing_id).set(data, merge=True)

    async def delete(self, hearing_id: str) -> None:
        await self._collection().document(hearing_id).delete()

    def _arguments(self, hearing_id: str) -> Any:
        return self._collection().document(hearing_id).collection(config.COLLECTION_HEARING_ARGUMENTS)

    async def list_arguments(self, hearing_id: str) -> list[dict[str, Any]]:
        """The hearing's recorded arguments, oldest first."""
        records = [
            {**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._arguments(hearing_id).stream()
        ]
        return sorted(records, key=lambda record: str(record.get("created_at", "")))

    async def get_argument(self, hearing_id: str, argument_id: str) -> dict[str, Any] | None:
        snapshot = await self._arguments(hearing_id).document(argument_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def save_argument(self, hearing_id: str, argument_id: str, data: dict[str, Any]) -> None:
        await self._arguments(hearing_id).document(argument_id).set(data)

    def _messages(self, hearing_id: str) -> Any:
        return self._collection().document(hearing_id).collection(config.COLLECTION_HEARING_MESSAGES)

    async def list_messages(self, hearing_id: str) -> list[dict[str, Any]]:
        """The hearing's conversation, oldest first."""
        records = [
            {**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._messages(hearing_id).stream()
        ]
        return sorted(records, key=lambda record: str(record.get("created_at", "")))

    async def get_message(self, hearing_id: str, message_id: str) -> dict[str, Any] | None:
        snapshot = await self._messages(hearing_id).document(message_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def save_message(self, hearing_id: str, message_id: str, data: dict[str, Any]) -> None:
        await self._messages(hearing_id).document(message_id).set(data, merge=True)
