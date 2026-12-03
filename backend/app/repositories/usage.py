"""Per-user token metering: usage_summaries/{user_id} totals + its `calls` log."""

from __future__ import annotations

import uuid
from typing import Any

from google.cloud.firestore import Increment, Query

from app import config
from app.repositories.base import Repository, get_utc_now


class UsageRepository(Repository):
    def _summary(self, user_id: str) -> Any:
        return self.db.collection(config.COLLECTION_USAGE_SUMMARIES).document(user_id)

    def _calls(self, user_id: str) -> Any:
        return self._summary(user_id).collection(config.COLLECTION_USAGE_CALLS)

    async def record_call(
        self,
        user_id: str,
        *,
        model_label: str,
        kind: str,
        input_tokens: int,
        output_tokens: int,
        is_estimated: bool,
        is_cut_off: bool,
        thinking_tokens: int = 0,
        search_count: int = 0,
        cost_micro_usd: int = 0,
        duration_seconds: float | None = None,
    ) -> None:
        call = {
            "user_id": user_id,
            "model_label": model_label,
            "kind": kind,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "total_tokens": input_tokens + output_tokens,
            "thinking_tokens": thinking_tokens,
            "is_estimated": is_estimated,
            "is_cut_off": is_cut_off,
            "search_count": search_count,
            "cost_usd": cost_micro_usd / config.MICRO_USD_PER_USD,
            "duration_seconds": duration_seconds,
            "created_at": get_utc_now(),
        }
        await self._calls(user_id).document(uuid.uuid4().hex).set(call)
        await self._summary(user_id).set(
            {
                "user_id": user_id,
                "input_tokens": Increment(input_tokens),
                "output_tokens": Increment(output_tokens),
                "thinking_tokens": Increment(thinking_tokens),
                "call_count": Increment(1),
                "search_count": Increment(search_count),
                "cost_micro_usd": Increment(cost_micro_usd),
                "updated_at": call["created_at"],
            },
            merge=True,
        )

    async def get_summary(self, user_id: str) -> dict[str, Any]:
        snapshot = await self._summary(user_id).get()
        if not snapshot.exists:
            return {}
        return snapshot.to_dict() or {}

    async def list_recent_calls(self, user_id: str, limit: int) -> list[dict[str, Any]]:
        query = self._calls(user_id).order_by("created_at", direction=Query.DESCENDING).limit(limit)
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.stream()]

    async def delete_all_calls(self, user_id: str) -> None:
        while True:
            snapshots = [
                snapshot async for snapshot in self._calls(user_id).limit(config.FIRESTORE_DELETE_BATCH_SIZE).stream()
            ]
            if not snapshots:
                break
            batch = self.db.batch()
            for snapshot in snapshots:
                batch.delete(snapshot.reference)
            await batch.commit()
        await self._summary(user_id).set(
            {
                "user_id": user_id,
                "input_tokens": 0,
                "output_tokens": 0,
                "thinking_tokens": 0,
                "call_count": 0,
                "search_count": 0,
                "cost_micro_usd": 0,
                "updated_at": get_utc_now(),
            }
        )
