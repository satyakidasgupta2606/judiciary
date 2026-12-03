"""Razorpay Orders API over HTTPS (one shared client, timeouts, no retries of order creation).

Only two calls are needed: create an order before Checkout opens, and fetch it to confirm it
was paid. Signatures are checked in app/services/payments.py.
"""

from __future__ import annotations

from typing import Any, Protocol

import httpx

from app import config
from app.core.errors import AppError


class PaymentGateway(Protocol):
    async def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str]) -> dict[str, Any]: ...

    async def fetch_order(self, order_id: str) -> dict[str, Any]: ...

    async def aclose(self) -> None: ...


class RazorpayGateway:
    def __init__(self) -> None:
        self._client = httpx.AsyncClient(
            base_url=config.RAZORPAY_API_URL, timeout=httpx.Timeout(config.RAZORPAY_TIMEOUT_SECONDS)
        )

    def _auth(self) -> httpx.BasicAuth:
        if not (config.RAZORPAY_KEY_ID and config.RAZORPAY_KEY_SECRET):
            raise AppError(503, "payments_not_configured", "Payments are not set up on the server yet.")
        return httpx.BasicAuth(config.RAZORPAY_KEY_ID, config.RAZORPAY_KEY_SECRET)

    async def _send(self, method: str, path: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = await self._client.request(method, path, auth=self._auth(), **kwargs)
        except httpx.HTTPError as error:
            raise AppError(502, "payment_gateway_unavailable", "Razorpay did not respond. Please try again.") from error
        if response.status_code >= 400:
            raise AppError(502, "payment_gateway_error", "Razorpay refused the request. Please try again later.")
        data: dict[str, Any] = response.json()
        return data

    async def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str]) -> dict[str, Any]:
        body = {"amount": amount_paise, "currency": config.RAZORPAY_CURRENCY, "receipt": receipt, "notes": notes}
        return await self._send("POST", "/orders", json=body)

    async def fetch_order(self, order_id: str) -> dict[str, Any]:
        return await self._send("GET", f"/orders/{order_id}")

    async def aclose(self) -> None:
        await self._client.aclose()
