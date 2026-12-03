from __future__ import annotations

import hashlib
import hmac
import json
from decimal import Decimal
from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.llm.output import Usage
from app.services.billing import compute_cost_micro_usd
from tests.conftest import CASE_ID, wait_job
from tests.test_documents import PROCEEDING_LINES, upload
from tests.test_turns import build_turn

USER_ID = "u1"


def _sign(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


async def _start(client: AsyncClient, amount: float = 5, key: str = "top-up-0001") -> dict[str, Any]:
    response = await client.post("/api/v1/payments", json={"amount_usd": amount}, headers={"Idempotency-Key": key})
    assert response.status_code == 201, response.text
    return response.json()


def _checkout_success(order: dict[str, Any], payment_id: str = "pay_0001") -> dict[str, str]:
    signature = _sign("key-secret", f"{order['order_id']}|{payment_id}".encode())
    return {"razorpay_order_id": order["order_id"], "razorpay_payment_id": payment_id, "razorpay_signature": signature}


async def _balance(client: AsyncClient) -> float:
    return float((await client.get("/api/v1/payments/summary")).json()["balance_usd"])


async def _webhook(client: AsyncClient, event: str, order_id: str, event_id: str, signature: str | None = None) -> int:
    body = json.dumps(
        {"event": event, "payload": {"payment": {"entity": {"id": "pay_hook", "order_id": order_id}}}}
    ).encode()
    headers = {
        "X-Razorpay-Signature": signature or _sign("webhook-secret", body),
        "X-Razorpay-Event-Id": event_id,
        "Content-Type": "application/json",
    }
    return (await client.post("/api/v1/payments/razorpay-webhook", content=body, headers=headers)).status_code


# ---- costs ------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("record", "usage", "searches", "expected"),
    [
        (
            {
                "pricing": [
                    {
                        "input_usd_per_million_tokens": 2.0,
                        "output_usd_per_million_tokens": 8.0,
                        "effective_date": "2025-01-01",
                    }
                ]
            },
            Usage(1_000_000, 500_000, False),
            0,
            6_000_000,
        ),
        (
            {
                "billing": "per_search",
                "search_pricing": [{"price_usd": 2.0, "search_count": 1000, "effective_date": "2025-01-01"}],
            },
            None,
            3,
            6000,
        ),
        ({"pricing": []}, Usage(1000, 1000, False), 0, 0),
        (None, Usage(1000, 1000, False), 0, 0),
    ],
)
def test_compute_cost_with_rate_returns_micro_usd(
    record: dict[str, Any] | None, usage: Usage | None, searches: int, expected: int
) -> None:
    assert compute_cost_micro_usd(record, usage, searches) == expected


async def test_get_summary_lists_prices_and_blocks_at_zero(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "BALANCE_FLOOR_USD", 0.0)
    summary = (await client.get("/api/v1/payments/summary")).json()
    assert summary["balance_usd"] == 0 and summary["is_blocked"] is True and summary["is_configured"] is True
    costs = {cost["model_id"]: cost for cost in summary["costs"]}
    assert (
        costs["gpt-4.1"]["input_usd_per_million_tokens"] == 2.0 and costs["gpt-4.1"]["choosable_in"] == "model_picker"
    )
    assert costs["cohere-rerank-3.5"]["price_usd"] == 2.0 and costs["cohere-rerank-3.5"]["search_count"] == 1000
    assert costs["gemini-2.5-flash-lite-rank"]["choosable_in"] == "rank_passages_with"
    assert [cost["model_type"] for cost in summary["costs"]] == sorted(
        (cost["model_type"] for cost in summary["costs"]), key=["chat", "embed", "rerank"].index
    )


async def test_get_quote_for_five_dollars_matches_charges(client: AsyncClient) -> None:
    quote = (await client.get("/api/v1/payments/quote", params={"amount_usd": 5})).json()
    assert (quote["service_charge_usd"], quote["gst_usd"], quote["total_usd"], quote["total_inr"]) == (
        0.5,
        0.99,
        6.49,
        571.12,
    )


# ---- top-up ----------------------------------------------------------------------------


async def test_create_payment_creates_one_order_per_idempotency_key(client: AsyncClient, services: Any) -> None:
    order = await _start(client)
    assert order["amount_paise"] == 57112 and order["currency"] == "INR" and order["key_id"] == "rzp_test_key"
    assert order["payment"]["status"] == "created" and order["prefill_email"] == "judge@court.in"
    again = await _start(client)
    assert again["order_id"] == order["order_id"] and len(services.payment_gateway.orders) == 1
    conflict = await client.post(
        "/api/v1/payments", json={"amount_usd": 10}, headers={"Idempotency-Key": "top-up-0001"}
    )
    assert conflict.status_code == 409 and conflict.json()["code"] == "idempotency_conflict"


async def test_verify_paid_order_credits_balance_exactly_once(client: AsyncClient, services: Any) -> None:
    order = await _start(client)
    pending = await client.post(f"/api/v1/payments/{order['payment']['id']}/verify", json=_checkout_success(order))
    assert pending.json()["status"] == "created" and await _balance(client) == 0  # Razorpay not paid yet
    services.payment_gateway.orders[order["order_id"]]["status"] = "paid"
    for _ in range(2):
        paid = await client.post(f"/api/v1/payments/{order['payment']['id']}/verify", json=_checkout_success(order))
        assert paid.json()["status"] == "paid" and paid.json()["razorpay_payment_id"] == "pay_0001"
    assert await _balance(client) == 5.0
    assert await _webhook(client, "order.paid", order["order_id"], "evt_1") == 204
    assert await _balance(client) == 5.0  # the webhook after verify adds nothing


async def test_verify_with_wrong_signature_returns_400(client: AsyncClient, services: Any) -> None:
    order = await _start(client)
    services.payment_gateway.orders[order["order_id"]]["status"] = "paid"
    forged = {**_checkout_success(order), "razorpay_signature": "0" * 64}
    response = await client.post(f"/api/v1/payments/{order['payment']['id']}/verify", json=forged)
    assert response.status_code == 400 and response.json()["code"] == "invalid_payment_signature"
    assert await _balance(client) == 0


async def test_webhook_paid_credits_once_and_ignores_retries_and_forgeries(client: AsyncClient) -> None:
    order = await _start(client)
    assert await _webhook(client, "payment.captured", order["order_id"], "evt_9", signature="f" * 64) == 400
    assert await _webhook(client, "payment.captured", order["order_id"], "evt_1") == 204
    assert await _webhook(client, "payment.captured", order["order_id"], "evt_1") == 204  # Razorpay retry
    assert await _webhook(client, "order.paid", order["order_id"], "evt_2") == 204  # second event, same order
    assert await _balance(client) == 5.0
    history = (await client.get("/api/v1/payments")).json()["items"]
    assert history[0]["status"] == "paid" and history[0]["razorpay_payment_id"] == "pay_hook"


async def test_failed_checkout_then_paid_webhook_ends_paid(client: AsyncClient) -> None:
    order = await _start(client)
    failed = await client.post(f"/api/v1/payments/{order['payment']['id']}/fail", json={"reason": "Card declined"})
    assert failed.json()["status"] == "failed" and failed.json()["failure_reason"] == "Card declined"
    await _webhook(client, "order.paid", order["order_id"], "evt_1")
    assert (await client.get("/api/v1/payments")).json()["items"][0]["status"] == "paid"


async def test_list_payments_is_newest_first_and_paged(client: AsyncClient) -> None:
    for index in range(3):
        await _start(client, amount=index + 1, key=f"top-up-000{index}")
    first = (await client.get("/api/v1/payments", params={"limit": 2})).json()
    assert [item["amount_usd"] for item in first["items"]] == [3, 2] and first["next_cursor"]
    rest = (await client.get("/api/v1/payments", params={"limit": 2, "cursor": first["next_cursor"]})).json()
    assert [item["amount_usd"] for item in rest["items"]] == [1] and rest["next_cursor"] is None


async def test_create_payment_without_razorpay_keys_returns_503(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "RAZORPAY_KEY_SECRET", "")
    response = await client.post("/api/v1/payments", json={"amount_usd": 5})
    assert response.status_code == 503 and response.json()["code"] == "payments_not_configured"


# ---- spending ----------------------------------------------------------------------------


async def test_ask_ai_with_no_balance_is_refused_then_charged_after_top_up(
    client: AsyncClient, case: dict[str, Any], services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    monkeypatch.setattr(config, "BALANCE_FLOOR_USD", 0.0)
    refused = await client.post(f"/api/v1/cases/{CASE_ID}/turns/stream", json=build_turn())
    assert refused.status_code == 402 and refused.json()["code"] == "insufficient_balance"

    order = await _start(client)
    await _webhook(client, "order.paid", order["order_id"], "evt_1")
    answered = await client.post(f"/api/v1/cases/{CASE_ID}/turns/stream", json=build_turn(model_id="gpt-4.1"))
    assert answered.status_code == 200
    balance = await _balance(client)
    usage = (await client.get("/api/v1/me/usage")).json()
    chat_call = next(call for call in usage["recent_calls"] if call["kind"] == "chat")
    assert chat_call["cost_usd"] > 0
    kinds = sorted(call["kind"] for call in usage["recent_calls"])
    assert kinds == ["chat", "document_embedding", "query_embedding"]  # each AI step is charged
    assert balance == pytest.approx(5.0 - usage["cost_usd"])  # the $5 top-up less everything charged
    assert usage["balance_usd"] == pytest.approx(balance) and usage["usd_to_inr_rate"] > 0
    assert chat_call["duration_seconds"] is not None

    assert (await client.delete("/api/v1/me/usage")).status_code == 204
    cleared = (await client.get("/api/v1/me/usage")).json()
    assert cleared["call_count"] == 0 and cleared["cost_usd"] == 0 and cleared["thinking_tokens"] == 0
    assert cleared["balance_usd"] == pytest.approx(balance)  # clearing the log refunds nothing


async def test_embedding_is_charged_at_the_enabled_embed_models_price(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    await client.get("/api/v1/models")  # seeds Gemini Embedding 2 as the enabled Embed model ($0.20 / 1M)
    accepted = await upload(client, "court-proceedings", "Day 1.pdf", PROCEEDING_LINES)
    await wait_job(client, accepted["job"]["id"])
    calls = (await client.get("/api/v1/me/usage")).json()["recent_calls"]
    embedding = next(call for call in calls if call["kind"] == "document_embedding")
    assert embedding["model_label"] == "Gemini Embedding 2" and embedding["cost_usd"] > 0
    assert embedding["duration_seconds"] is not None
    summary = (await client.get("/api/v1/payments/summary")).json()
    embed_cost = next(cost for cost in summary["costs"] if cost["model_type"] == "embed")
    assert embed_cost["choosable_in"] == "fixed" and embed_cost["is_in_use"] is True
    assert Decimal(str(summary["balance_usd"])) < 0  # charged against an empty balance (floor is off in tests)
