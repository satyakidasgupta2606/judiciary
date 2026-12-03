from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Header, Path, Query, Request, Response

from app import config
from app.api.v1.routes._util import IdempotencyKey
from app.deps import AppServices, CurrentUser
from app.schemas.charges import TopUpExample
from app.schemas.common import Page
from app.schemas.payments import (
    PaymentFailure,
    PaymentOrderRead,
    PaymentRead,
    PaymentSummaryRead,
    PaymentVerify,
    TopUpCreate,
)
from app.services.payments import PaymentService, handle_webhook

router = APIRouter(prefix="/payments", tags=["payments"])

PaymentId = Annotated[
    str,
    Path(
        min_length=config.RESOURCE_ID_MIN_CHARS,
        max_length=config.RESOURCE_ID_MAX_CHARS,
        pattern=config.RESOURCE_ID_PATTERN,
    ),
]


@router.get("/summary", response_model=PaymentSummaryRead, summary="My balance and what each AI step costs")
async def get_payment_summary(services: AppServices, user: CurrentUser) -> PaymentSummaryRead:
    return await PaymentService(services, user).get_summary()


@router.get("/quote", response_model=TopUpExample, summary="Service charge, GST and rupee total for a top-up")
async def get_top_up_quote(
    services: AppServices,
    user: CurrentUser,
    amount_usd: Annotated[float, Query(ge=config.TOP_UP_USD_RANGE[0], le=config.TOP_UP_USD_RANGE[1])],
) -> TopUpExample:
    return await PaymentService(services, user).quote(amount_usd)


@router.get("", response_model=Page[PaymentRead], summary="My top-ups, newest first")
async def list_payments(
    services: AppServices,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=config.PAYMENT_PAGE_SIZE_MAX)] = config.PAYMENT_PAGE_SIZE_DEFAULT,
    cursor: Annotated[str | None, Query(max_length=config.CURSOR_MAX_CHARS)] = None,
) -> Page[PaymentRead]:
    return await PaymentService(services, user).list_payments(limit=limit, cursor=cursor)


@router.post("", response_model=PaymentOrderRead, status_code=201, summary="Start a top-up (a Razorpay order)")
async def create_payment(
    body: TopUpCreate, services: AppServices, user: CurrentUser, idempotency_key: IdempotencyKey = None
) -> PaymentOrderRead:
    return await PaymentService(services, user).create_order(body.amount_usd, idempotency_key)


@router.post("/{payment_id}/verify", response_model=PaymentRead, summary="Confirm a Checkout payment")
async def verify_payment(
    payment_id: PaymentId, body: PaymentVerify, services: AppServices, user: CurrentUser
) -> PaymentRead:
    return await PaymentService(services, user).verify(payment_id, body)


@router.post("/{payment_id}/fail", response_model=PaymentRead, summary="Record a failed Checkout payment")
async def fail_payment(
    payment_id: PaymentId, body: PaymentFailure, services: AppServices, user: CurrentUser
) -> PaymentRead:
    return await PaymentService(services, user).mark_failed(payment_id, body.reason)


@router.post("/razorpay-webhook", status_code=204, summary="Razorpay webhook (signed; no user token)")
async def receive_razorpay_webhook(
    request: Request,
    services: AppServices,
    signature: Annotated[str, Header(alias="X-Razorpay-Signature")] = "",
    event_id: Annotated[str | None, Header(alias="X-Razorpay-Event-Id")] = None,
) -> Response:
    await handle_webhook(services, await request.body(), signature, event_id)
    return Response(status_code=204)
