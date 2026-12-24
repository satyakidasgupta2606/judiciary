from __future__ import annotations

import uuid
from typing import Any

from google.cloud.firestore_v1 import FieldFilter

from app import config
from app.repositories.base import Repository, build_eq_filter
from app.repositories.list_cache import drop_cached_docs, get_cached_doc, put_cached_doc


class RosterRepository(Repository):
    """Hearings, each stored with its month (YYYY-MM) so a month loads with one equality filter."""

    def _collection(self) -> Any:
        return self.db.collection(config.COLLECTION_ROSTER)

    async def find_by_join_token(self, token: str) -> dict[str, Any] | None:
        """The hearing a join link belongs to (kept briefly: asked on every hearing-page request)."""
        is_found, record = get_cached_doc(self.db, config.COLLECTION_ROSTER, f"token:{token}")
        if is_found:
            return record
        found = await self.list_where("join_token", token)
        record = found[0] if found else None
        put_cached_doc(self.db, config.COLLECTION_ROSTER, f"token:{token}", record)
        return record

    async def list_before(self, day: str) -> list[dict[str, Any]]:
        """Hearings dated before `day` (YYYY-MM-DD), by date and time."""
        query = self._collection().where(filter=FieldFilter("hearing_date", "<", day))
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
        return sorted(records, key=lambda r: (r.get("hearing_date", ""), r.get("start_time", "")), reverse=True)

    async def list_where(self, field: str, value: str) -> list[dict[str, Any]]:
        query = self._collection().where(filter=build_eq_filter(field, value))
        records = [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]
        return sorted(
            records, key=lambda r: (r.get("hearing_date", ""), r.get("start_time", ""), r.get("court_no", ""))
        )

    async def get(self, hearing_id: str) -> dict[str, Any] | None:
        is_found, record = get_cached_doc(self.db, config.COLLECTION_ROSTER, f"id:{hearing_id}")
        if is_found:
            return record
        snapshot = await self._collection().document(hearing_id).get()
        record = {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None
        put_cached_doc(self.db, config.COLLECTION_ROSTER, f"id:{hearing_id}", record)
        return record

    async def add(self, data: dict[str, Any]) -> str:
        hearing_id = uuid.uuid4().hex
        await self._collection().document(hearing_id).set(data)
        drop_cached_docs(self.db, config.COLLECTION_ROSTER)
        return hearing_id

    async def save(self, hearing_id: str, data: dict[str, Any]) -> None:
        await self._collection().document(hearing_id).set(data, merge=True)
        drop_cached_docs(self.db, config.COLLECTION_ROSTER)

    async def delete(self, hearing_id: str) -> None:
        await self._collection().document(hearing_id).delete()
        drop_cached_docs(self.db, config.COLLECTION_ROSTER)

    def _retrieval(self, hearing_id: str) -> Any:
        return self._collection().document(hearing_id).collection(config.COLLECTION_HEARING_RETRIEVAL)

    async def get_retrieval(self, hearing_id: str, user_id: str) -> dict[str, Any] | None:
        """One person's Retrieval settings for the hearing (None until they set them)."""
        snapshot = await self._retrieval(hearing_id).document(user_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    async def save_retrieval(self, hearing_id: str, user_id: str, data: dict[str, Any]) -> None:
        await self._retrieval(hearing_id).document(user_id).set(data)

    async def get_brief(self, hearing_id: str, user_id: str) -> dict[str, Any] | None:
        """An advocate's points for their AI advocate in this hearing (None: none yet)."""
        snapshot = await self._briefs(hearing_id).document(user_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    async def save_brief(self, hearing_id: str, user_id: str, data: dict[str, Any]) -> None:
        await self._briefs(hearing_id).document(user_id).set(data)

    async def get_human_points(self, hearing_id: str, user_id: str) -> dict[str, Any] | None:
        """An advocate's own notes for their next turn (the AI reviews and adds to them)."""
        snapshot = await self._human_points(hearing_id).document(user_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    async def save_human_points(self, hearing_id: str, user_id: str, data: dict[str, Any]) -> None:
        await self._human_points(hearing_id).document(user_id).set(data)

    def _human_points(self, hearing_id: str) -> Any:
        return self._collection().document(hearing_id).collection(config.COLLECTION_HEARING_HUMAN_POINTS)

    def _briefs(self, hearing_id: str) -> Any:
        return self._collection().document(hearing_id).collection(config.COLLECTION_HEARING_AI_BRIEFS)

    async def save_argument_extra(self, hearing_id: str, argument_id: str, kind: str, data: dict[str, Any]) -> None:
        """An AI argument's prompt (kind "prompt") or passages found (kind "passages")."""
        await self._argument_extra(hearing_id, kind).document(argument_id).set(data)

    async def get_argument_extra(self, hearing_id: str, argument_id: str, kind: str) -> dict[str, Any] | None:
        snapshot = await self._argument_extra(hearing_id, kind).document(argument_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    def _argument_extra(self, hearing_id: str, kind: str) -> Any:
        name = (
            config.COLLECTION_HEARING_ARGUMENT_PROMPTS
            if kind == "prompt"
            else config.COLLECTION_HEARING_ARGUMENT_PASSAGES
        )
        return self._collection().document(hearing_id).collection(name)

    def _bench(self, hearing_id: str) -> Any:
        return self._collection().document(hearing_id).collection(config.COLLECTION_HEARING_BENCH)

    async def list_bench(self, hearing_id: str) -> list[dict[str, Any]]:
        """The bench's questions and comments and the advocates' replies, oldest first."""
        items = [
            {**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in self._bench(hearing_id).stream()
        ]
        return sorted(items, key=lambda item: str(item.get("created_at", "")))

    async def get_bench(self, hearing_id: str, item_id: str) -> dict[str, Any] | None:
        snapshot = await self._bench(hearing_id).document(item_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def save_bench(self, hearing_id: str, item_id: str, data: dict[str, Any]) -> None:
        await self._bench(hearing_id).document(item_id).set(data, merge=True)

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
