"""Chat threads: threads/{user_id}__{case_id} with a `turns` subcollection.

One turn = the judge's question + the assistant's answer, so deleting or
exporting a turn is a single document operation.
"""

from __future__ import annotations

from typing import Any

from google.api_core.exceptions import AlreadyExists
from google.cloud.firestore import Query

from app import config
from app.core.errors import AppError
from app.repositories.base import Repository


def build_thread_id(user_id: str, case_id: str) -> str:
    return f"{user_id}__{case_id}"


class ThreadRepository(Repository):
    def _thread(self, thread_id: str) -> Any:
        return self.db.collection(config.COLLECTION_THREADS).document(thread_id)

    def _turns(self, thread_id: str) -> Any:
        return self._thread(thread_id).collection(config.COLLECTION_THREAD_TURNS)

    async def get_thread(self, thread_id: str) -> dict[str, Any] | None:
        snapshot = await self._thread(thread_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    async def save_thread(self, thread_id: str, data: dict[str, Any]) -> None:
        await self._thread(thread_id).set(data, merge=True)

    async def list_recent_turns(self, thread_id: str, *, limit: int, before: str | None = None) -> list[dict[str, Any]]:
        """Newest first."""
        query = self._turns(thread_id).order_by("created_at", direction=Query.DESCENDING)
        if before:
            query = query.start_after({"created_at": before})
        query = query.limit(limit)
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]

    async def get_turn(self, thread_id: str, turn_id: str) -> dict[str, Any] | None:
        snapshot = await self._turns(thread_id).document(turn_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def has_turn(self, thread_id: str, turn_id: str) -> bool:
        return bool((await self._turns(thread_id).document(turn_id).get()).exists)

    async def create_turn(self, thread_id: str, turn_id: str, data: dict[str, Any]) -> None:
        try:
            await self._turns(thread_id).document(turn_id).create(data)
        except AlreadyExists as error:
            raise AppError(409, "duplicate_turn", "This message was already sent.") from error

    def _prompts(self, thread_id: str) -> Any:
        return self._thread(thread_id).collection(config.COLLECTION_THREAD_PROMPTS)

    async def save_prompt(self, thread_id: str, turn_id: str, data: dict[str, Any]) -> None:
        await self._prompts(thread_id).document(turn_id).set(data)

    async def get_prompt(self, thread_id: str, turn_id: str) -> dict[str, Any] | None:
        snapshot = await self._prompts(thread_id).document(turn_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    def _passages(self, thread_id: str) -> Any:
        return self._thread(thread_id).collection(config.COLLECTION_THREAD_PASSAGES)

    async def save_passages(self, thread_id: str, turn_id: str, data: dict[str, Any]) -> None:
        await self._passages(thread_id).document(turn_id).set(data)

    async def get_passages(self, thread_id: str, turn_id: str) -> dict[str, Any] | None:
        snapshot = await self._passages(thread_id).document(turn_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    async def delete_turn(self, thread_id: str, turn_id: str) -> None:
        await self._turns(thread_id).document(turn_id).delete()
        await self._prompts(thread_id).document(turn_id).delete()
        await self._passages(thread_id).document(turn_id).delete()
