"""Balances and top-ups.

* balances/{user_id}: `balance_micro_usd` (whole micro-dollars, so sums never drift).
* balances/{user_id}/payments/{payment_id}: one top-up and its Razorpay order.
* balances/{user_id}/payment_credits/{payment_id}: written once, in the same batch as the
  credit, so a payment can never be credited twice (verify and webhook may both arrive).
* razorpay_orders/{order_id} -> user and payment, for webhooks (which carry only Razorpay ids).
* razorpay_events/{event_id}: webhook deliveries already handled (Razorpay retries them).
"""

from __future__ import annotations

from typing import Any

from google.api_core.exceptions import AlreadyExists
from google.cloud.firestore import Increment, Query

from app import config
from app.repositories.base import Repository, get_utc_now


class BillingRepository(Repository):
    def _balance(self, user_id: str) -> Any:
        return self.db.collection(config.COLLECTION_BALANCES).document(user_id)

    def _payments(self, user_id: str) -> Any:
        return self._balance(user_id).collection(config.COLLECTION_PAYMENTS)

    def _credits(self, user_id: str) -> Any:
        return self._balance(user_id).collection(config.COLLECTION_PAYMENT_CREDITS)

    # ---- balance ----------------------------------------------------------------------

    async def get_balance_micro_usd(self, user_id: str) -> int:
        snapshot = await self._balance(user_id).get()
        return int((snapshot.to_dict() or {}).get("balance_micro_usd", 0)) if snapshot.exists else 0

    async def add_to_balance(self, user_id: str, micro_usd: int) -> None:
        """Atomic: concurrent charges and credits never overwrite each other."""
        await self._balance(user_id).set(
            {"user_id": user_id, "balance_micro_usd": Increment(micro_usd), "updated_at": get_utc_now()}, merge=True
        )

    # ---- payments ---------------------------------------------------------------------

    async def get_payment(self, user_id: str, payment_id: str) -> dict[str, Any] | None:
        snapshot = await self._payments(user_id).document(payment_id).get()
        return {**(snapshot.to_dict() or {}), "id": snapshot.id} if snapshot.exists else None

    async def create_payment(self, user_id: str, payment_id: str, record: dict[str, Any]) -> None:
        await self._payments(user_id).document(payment_id).create(record)
        await (
            self.db.collection(config.COLLECTION_RAZORPAY_ORDERS)
            .document(record["razorpay_order_id"])
            .set({"user_id": user_id, "payment_id": payment_id})
        )

    async def update_payment(self, user_id: str, payment_id: str, changes: dict[str, Any]) -> None:
        await self._payments(user_id).document(payment_id).set(changes, merge=True)

    async def list_payments(self, user_id: str, *, limit: int, before: str | None) -> list[dict[str, Any]]:
        """Newest first."""
        query = self._payments(user_id).order_by("created_at", direction=Query.DESCENDING)
        if before:
            query = query.start_after({"created_at": before})
        return [{**(snapshot.to_dict() or {}), "id": snapshot.id} async for snapshot in query.limit(limit).stream()]

    async def find_order(self, order_id: str) -> tuple[str, str] | None:
        """(user_id, payment_id) for a Razorpay order, or None if it isn't ours."""
        snapshot = await self.db.collection(config.COLLECTION_RAZORPAY_ORDERS).document(order_id).get()
        if not snapshot.exists:
            return None
        data = snapshot.to_dict() or {}
        return str(data["user_id"]), str(data["payment_id"])

    async def credit_payment(self, user_id: str, payment: dict[str, Any], razorpay_payment_id: str) -> bool:
        """Mark paid and add the top-up to the balance, exactly once. False if it already was."""
        now = get_utc_now()
        batch = self.db.batch()
        batch.create(self._credits(user_id).document(payment["id"]), {"credited_at": now})
        batch.set(
            self._balance(user_id),
            {"user_id": user_id, "balance_micro_usd": Increment(int(payment["credit_micro_usd"])), "updated_at": now},
            merge=True,
        )
        batch.set(
            self._payments(user_id).document(payment["id"]),
            {"status": "paid", "razorpay_payment_id": razorpay_payment_id, "paid_at": now},
            merge=True,
        )
        try:
            await batch.commit()
        except AlreadyExists:
            return False
        return True

    async def claim_event(self, event_id: str) -> bool:
        """True the first time a webhook delivery is seen; False for Razorpay's retries."""
        try:
            await (
                self.db.collection(config.COLLECTION_RAZORPAY_EVENTS)
                .document(event_id)
                .create({"received_at": get_utc_now()})
            )
        except AlreadyExists:
            return False
        return True
