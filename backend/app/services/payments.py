"""Payment: balance, the price of each AI step, and top-ups through Razorpay.

Flow (React + FastAPI §10.2, Razorpay Standard Checkout):
1. POST /payments creates a Razorpay order for the top-up's total in paise (Idempotency-Key).
2. The app opens Razorpay Checkout with that order.
3. On success the app sends the three ids to /payments/{id}/verify: the signature is checked
   with the key secret against the order id we stored, the order is fetched from Razorpay, and
   when it is paid the top-up is credited, exactly once.
4. Razorpay's webhook (order.paid / payment.captured) credits it too, for payments whose
   browser closed before step 3; whichever arrives first credits, the other does nothing.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import uuid
from decimal import ROUND_HALF_UP, Decimal
from typing import Any

from app import config
from app.core.errors import AppError
from app.deps import User
from app.infra.container import Services
from app.repositories.base import decode_cursor, encode_cursor, get_utc_now
from app.repositories.billing import BillingRepository
from app.repositories.models import ModelRepository
from app.schemas.charges import TopUpExample
from app.schemas.common import Page
from app.schemas.payments import (
    AmountRangeRead,
    CostRead,
    PaymentOrderRead,
    PaymentRead,
    PaymentSummaryRead,
    PaymentVerify,
)
from app.services.billing import to_micro_usd, to_usd
from app.services.charges import ChargesService, compute_top_up
from app.services.models import get_current_rate, get_latest_today

logger = logging.getLogger(__name__)


def is_gateway_configured() -> bool:
    return bool(config.RAZORPAY_KEY_ID and config.RAZORPAY_KEY_SECRET)


def _sign(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode("utf-8"), message, hashlib.sha256).hexdigest()


def is_payment_signature_valid(order_id: str, payment_id: str, signature: str) -> bool:
    """Checkout's signature: HMAC-SHA256 of '<our stored order id>|<payment id>' with the key secret."""
    if not config.RAZORPAY_KEY_SECRET:
        return False
    expected = _sign(config.RAZORPAY_KEY_SECRET, f"{order_id}|{payment_id}".encode())
    return hmac.compare_digest(expected, signature)


def is_webhook_signature_valid(raw_body: bytes, signature: str) -> bool:
    """X-Razorpay-Signature: HMAC-SHA256 of the raw body with the webhook secret (not the key secret)."""
    if not config.RAZORPAY_WEBHOOK_SECRET:
        return False
    return hmac.compare_digest(_sign(config.RAZORPAY_WEBHOOK_SECRET, raw_body), signature)


def to_payment_read(record: dict[str, Any]) -> PaymentRead:
    return PaymentRead.model_validate(record)


def _build_cost(spec: Any, record: dict[str, Any]) -> CostRead:
    today = get_latest_today()
    rate = get_current_rate(record.get("pricing") or [], today)
    search_rate = get_current_rate(record.get("search_pricing") or [], today)
    is_per_search = spec.billing == "per_search"
    if is_per_search:
        is_free = search_rate is None or float(search_rate["price_usd"]) == 0
    else:
        is_free = rate is None or (
            float(rate["input_usd_per_million_tokens"]) == 0 and float(rate["output_usd_per_million_tokens"]) == 0
        )
    if spec.model_type == "chat":
        choosable_in, is_in_use = "model_picker", False
    elif spec.model_type == "rerank":
        choosable_in, is_in_use = "rank_passages_with", False
    elif spec.is_enabled:  # the one enabled Embed model embeds everything
        choosable_in, is_in_use = "fixed", True
    else:
        choosable_in, is_in_use = "not_used", False
    return CostRead(
        model_id=spec.id,
        label=spec.label,
        model_type=spec.model_type,
        billing=spec.billing,
        input_usd_per_million_tokens=None if is_per_search or not rate else rate["input_usd_per_million_tokens"],
        output_usd_per_million_tokens=None if is_per_search or not rate else rate["output_usd_per_million_tokens"],
        input_audio_usd_per_million_tokens=(rate or {}).get("input_audio_usd_per_million_tokens"),
        input_video_usd_per_million_tokens=(rate or {}).get("input_video_usd_per_million_tokens"),
        output_audio_usd_per_million_tokens=(rate or {}).get("output_audio_usd_per_million_tokens"),
        price_usd=search_rate["price_usd"] if is_per_search and search_rate else None,
        search_count=search_rate["search_count"] if is_per_search and search_rate else None,
        is_free=is_free,
        choosable_in=choosable_in,
        is_in_use=is_in_use,
    )


class PaymentService:
    def __init__(self, services: Services, user: User) -> None:
        self.services = services
        self.user = user
        self.repo = BillingRepository(services.db)

    async def get_summary(self) -> PaymentSummaryRead:
        balance = to_usd(await self.repo.get_balance_micro_usd(self.user.id))
        type_order = {
            "chat": 0,
            "embed": 1,
            "rerank": 2,
            "transcribe": 3,
            "live_transcribe": 4,
            "read_pages": 5,
            "live_voice": 6,
        }
        models = [
            (spec, record)
            for spec, record in await ModelRepository(self.services.db).list_with_records()
            if spec.is_enabled
        ]
        models.sort(key=lambda item: (type_order.get(item[0].model_type, 9), item[0].label.lower()))
        return PaymentSummaryRead(
            balance_usd=balance,
            is_blocked=balance <= config.BALANCE_FLOOR_USD,
            is_configured=is_gateway_configured(),
            top_up=AmountRangeRead(
                min=config.TOP_UP_USD_RANGE[0], max=config.TOP_UP_USD_RANGE[1], default=config.TOP_UP_USD_DEFAULT
            ),
            costs=[_build_cost(spec, record) for spec, record in models],
        )

    async def quote(self, amount_usd: float) -> TopUpExample:
        """The top-up's charges at the Charges row in effect today."""
        in_effect = await ChargesService(self.services).get_row_in_effect()
        if in_effect is None:
            raise AppError(503, "charges_not_set", "No charges are in effect today. Ask an administrator.")
        return compute_top_up(Decimal(str(amount_usd)), in_effect)

    async def create_order(self, amount_usd: float, idempotency_key: str | None) -> PaymentOrderRead:
        if not is_gateway_configured():
            raise AppError(503, "payments_not_configured", "Payments are not set up on the server yet.")
        payment_id = (
            uuid.uuid5(uuid.NAMESPACE_URL, f"payment:{self.user.id}:{idempotency_key}").hex
            if idempotency_key
            else uuid.uuid4().hex
        )
        existing = await self.repo.get_payment(self.user.id, payment_id)
        if existing is not None:  # a retried request: the same order, never a second one
            if existing["amount_usd"] != amount_usd:
                raise AppError(409, "idempotency_conflict", "This payment was already started with another amount.")
            return self._to_order(existing)

        quote = await self.quote(amount_usd)
        amount_paise = int(
            (Decimal(str(quote.total_inr)) * config.PAISE_PER_RUPEE).quantize(Decimal(1), rounding=ROUND_HALF_UP)
        )
        order = await self.services.payment_gateway.create_order(
            amount_paise=amount_paise,
            receipt=payment_id,
            notes={"user_id": self.user.id, "payment_id": payment_id},
        )
        record = {
            "user_id": self.user.id,
            "status": "created",
            "amount_usd": quote.top_up_usd,
            "credit_micro_usd": to_micro_usd(Decimal(str(quote.top_up_usd))),
            "service_charge_usd": quote.service_charge_usd,
            "gst_usd": quote.gst_usd,
            "total_usd": quote.total_usd,
            "total_inr": quote.total_inr,
            "usd_to_inr_rate": quote.usd_to_inr_rate,
            "charges_effective_date": quote.effective_date.isoformat(),
            "amount_paise": amount_paise,
            "razorpay_order_id": order["id"],
            "razorpay_payment_id": None,
            "failure_reason": None,
            "created_at": get_utc_now(),
            "paid_at": None,
        }
        await self.repo.create_payment(self.user.id, payment_id, record)
        return self._to_order({**record, "id": payment_id})

    def _to_order(self, record: dict[str, Any]) -> PaymentOrderRead:
        return PaymentOrderRead(
            payment=to_payment_read(record),
            key_id=config.RAZORPAY_KEY_ID,
            order_id=record["razorpay_order_id"],
            amount_paise=int(record["amount_paise"]),
            currency=config.RAZORPAY_CURRENCY,
            name=config.APP_TITLE,
            description=f"Balance top-up of ${record['amount_usd']:,.2f}",
            prefill_email=self.user.email,
        )

    async def _get_own(self, payment_id: str) -> dict[str, Any]:
        payment = await self.repo.get_payment(self.user.id, payment_id)
        if payment is None:
            raise AppError(404, "payment_not_found", "Payment not found.")
        return payment

    async def verify(self, payment_id: str, body: PaymentVerify) -> PaymentRead:
        payment = await self._get_own(payment_id)
        if payment["status"] == "paid":
            return to_payment_read(payment)
        order_id = payment["razorpay_order_id"]
        if body.razorpay_order_id != order_id or not is_payment_signature_valid(
            order_id, body.razorpay_payment_id, body.razorpay_signature
        ):
            logger.warning("Payment signature rejected", extra={"fields": {"payment_id": payment_id}})
            raise AppError(400, "invalid_payment_signature", "The payment could not be verified.")
        order = await self.services.payment_gateway.fetch_order(order_id)
        if order.get("status") == "paid":
            await self.repo.credit_payment(self.user.id, payment, body.razorpay_payment_id)
        return to_payment_read(await self._get_own(payment_id))

    async def mark_failed(self, payment_id: str, reason: str) -> PaymentRead:
        """Checkout reported a failure; a later success (webhook) still credits it."""
        payment = await self._get_own(payment_id)
        if payment["status"] == "created":
            await self.repo.update_payment(
                self.user.id, payment_id, {"status": "failed", "failure_reason": reason or "Payment failed."}
            )
        return to_payment_read(await self._get_own(payment_id))

    async def list_payments(self, *, limit: int, cursor: str | None) -> Page[PaymentRead]:
        records = await self.repo.list_payments(self.user.id, limit=limit + 1, before=decode_cursor(cursor))
        items = [to_payment_read(record) for record in records[:limit]]
        next_cursor = encode_cursor(records[limit - 1]["created_at"]) if len(records) > limit else None
        return Page[PaymentRead](items=items, next_cursor=next_cursor)


async def handle_webhook(services: Services, raw_body: bytes, signature: str, event_id: str | None) -> None:
    """Razorpay webhook: verified on the raw body, each delivery handled once."""
    if not is_webhook_signature_valid(raw_body, signature):
        raise AppError(400, "invalid_webhook_signature", "Webhook signature rejected.")
    repo = BillingRepository(services.db)
    if event_id and not await repo.claim_event(event_id):
        return  # a retry of a delivery already handled
    event: dict[str, Any] = json.loads(raw_body)
    name = str(event.get("event", ""))
    payload = event.get("payload") or {}
    payment_entity = (payload.get("payment") or {}).get("entity") or {}
    order_id = payment_entity.get("order_id") or ((payload.get("order") or {}).get("entity") or {}).get("id")
    if not order_id:
        return
    found = await repo.find_order(str(order_id))
    if found is None:
        return  # not an order this app created
    user_id, payment_id = found
    payment = await repo.get_payment(user_id, payment_id)
    if payment is None:
        return
    if name in config.RAZORPAY_PAID_EVENTS:
        await repo.credit_payment(user_id, payment, str(payment_entity.get("id") or payment.get("razorpay_payment_id")))
    elif name in config.RAZORPAY_FAILED_EVENTS and payment["status"] == "created":
        reason = str(payment_entity.get("error_description") or "Payment failed.")
        await repo.update_payment(user_id, payment_id, {"status": "failed", "failure_reason": reason})
