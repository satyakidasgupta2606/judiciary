from __future__ import annotations

from typing import Any

from app import config
from app.repositories.base import Repository, get_utc_now


class UserRepository(Repository):
    async def get(self, user_id: str) -> dict[str, Any] | None:
        snapshot = await self.db.collection(config.COLLECTION_USERS).document(user_id).get()
        return snapshot.to_dict() if snapshot.exists else None

    async def save_profile(self, user_id: str, *, email: str | None, full_name: str) -> dict[str, Any]:
        existing = await self.get(user_id) or {}
        record = {
            "email": email,
            "full_name": full_name,
            # Role is assigned server-side only; clients cannot choose it.
            "role": existing.get("role", "judge"),
            "updated_at": get_utc_now(),
        }
        if "created_at" not in existing:
            record["created_at"] = record["updated_at"]
        await self.db.collection(config.COLLECTION_USERS).document(user_id).set(record, merge=True)
        return {**existing, **record}
