"""What AI work costs, charged to the user's balance (Payment).

Every metered call is priced at its model's current rate (Master -> Add / Update Model):
per 1M input and output tokens, or per search for per-search rerankers. The cost is stored
on the call and taken off the balance. When the balance is at or below
`config.BALANCE_FLOOR_USD`, new AI work is refused with 402 insufficient_balance.
"""

from __future__ import annotations

from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Literal

from app import config
from app.core.errors import AppError
from app.infra.container import Services
from app.llm.output import Usage, estimate_tokens
from app.repositories.billing import BillingRepository
from app.repositories.models import ModelRepository
from app.repositories.usage import UsageRepository
from app.services.models import get_current_rate

_MILLION = Decimal(1_000_000)

EmbeddingKind = Literal["query_embedding", "document_embedding"]


def to_micro_usd(usd: Decimal) -> int:
    return int((usd * config.MICRO_USD_PER_USD).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def to_usd(micro_usd: int) -> float:
    return micro_usd / config.MICRO_USD_PER_USD


def compute_cost_micro_usd(record: dict[str, Any] | None, usage: Usage | None, search_count: int) -> int:
    """A call's cost at the model's rate in effect today; 0 if the model has no price."""
    if record is None:
        return 0
    today = datetime.now(UTC).date()
    if record.get("billing") == "per_search":
        rate = get_current_rate(record.get("search_pricing") or [], today)
        if rate is None or not search_count:
            return 0
        price = Decimal(str(rate["price_usd"])) / Decimal(int(rate["search_count"]))
        return to_micro_usd(price * search_count)
    rate = get_current_rate(record.get("pricing") or [], today)
    if rate is None or usage is None:
        return 0
    return to_micro_usd(compute_token_cost_usd(rate, usage))


def compute_token_cost_usd(rate: dict[str, Any], usage: Usage) -> Decimal:
    """Text at the text prices; a Live Voice model's sound and pictures at their own prices (a
    rate without them prices everything as text)."""

    def price(name: str, fallback: str) -> Decimal:
        value = rate.get(name)
        return Decimal(str(value if value is not None else rate[fallback]))

    media_in = usage.input_audio_tokens + usage.input_video_tokens
    text_in = max(0, usage.input_tokens - media_in)
    text_out = max(0, usage.output_tokens - usage.output_audio_tokens)
    cost = (
        price("input_usd_per_million_tokens", "input_usd_per_million_tokens") * text_in
        + price("input_audio_usd_per_million_tokens", "input_usd_per_million_tokens") * usage.input_audio_tokens
        + price("input_video_usd_per_million_tokens", "input_usd_per_million_tokens") * usage.input_video_tokens
        + price("output_usd_per_million_tokens", "output_usd_per_million_tokens") * text_out
        + price("output_audio_usd_per_million_tokens", "output_usd_per_million_tokens") * usage.output_audio_tokens
    )
    return cost / _MILLION


class BillingService:
    def __init__(self, services: Services, user_id: str) -> None:
        self.services = services
        self.user_id = user_id
        self.billing = BillingRepository(services.db)
        self.models = ModelRepository(services.db)

    async def get_balance_usd(self) -> float:
        return to_usd(await self.billing.get_balance_micro_usd(self.user_id))

    async def ensure_can_spend(self) -> None:
        """402 before AI work starts when the balance has run out."""
        balance = await self.get_balance_usd()
        if balance <= config.BALANCE_FLOOR_USD:
            raise AppError(
                402,
                "insufficient_balance",
                f"Your balance is ${balance:,.2f}. Top up under Payment to continue.",
                details={"balance_usd": balance},
            )

    async def charge(
        self,
        *,
        model_id: str | None,
        model_label: str,
        kind: str,
        usage: Usage | None,
        search_count: int = 0,
        is_cut_off: bool = False,
        duration_seconds: float | None = None,
    ) -> int:
        """Record one call with its cost and take the cost off the balance. Returns micro-US$."""
        if usage is None and not search_count:
            return 0
        record = await self.models.get_record(model_id) if model_id else None
        cost = compute_cost_micro_usd(record, usage, search_count)
        usage = usage or Usage()
        await UsageRepository(self.services.db).record_call(
            self.user_id,
            model_label=model_label,
            kind=kind,
            input_tokens=usage.input_tokens,
            output_tokens=usage.output_tokens,
            thinking_tokens=usage.thinking_tokens,
            is_estimated=usage.is_estimated,
            is_cut_off=is_cut_off,
            search_count=search_count,
            cost_micro_usd=cost,
            duration_seconds=duration_seconds,
        )
        if cost:
            await self.billing.add_to_balance(self.user_id, -cost)
        return cost

    async def charge_embedding(
        self, texts: list[str], *, kind: EmbeddingKind, duration_seconds: float | None = None
    ) -> int:
        """Embedding cost of `texts` at the enabled Embed model's price (the model they were
        embedded with). `kind` names the step in Token usage: a search question or a
        document's chunks."""
        if not texts:
            return 0
        spec = await self.models.get_embed_spec()
        if spec is None:
            return 0
        tokens = sum(estimate_tokens(text) for text in texts)
        return await self.charge(
            model_id=spec.id,
            model_label=spec.label,
            kind=kind,
            usage=Usage(tokens, 0, True),
            duration_seconds=duration_seconds,
        )
