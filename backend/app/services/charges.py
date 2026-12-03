"""Charges on balance top-ups: the schedule admins edit and the arithmetic of one top-up."""

from __future__ import annotations

from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from zoneinfo import ZoneInfo

from app import config
from app.core.errors import AppError
from app.infra.container import Services
from app.repositories.base import get_utc_now
from app.repositories.charges import ChargesRepository
from app.schemas.charges import ChargeRateItem, ChargeRateRead, ChargesRead, ChargesUpdate, TopUpExample


def get_today() -> date:
    """Today where payments are made (config.CHARGES_TIMEZONE)."""
    return datetime.now(ZoneInfo(config.CHARGES_TIMEZONE)).date()


def _round_money(value: Decimal) -> Decimal:
    return value.quantize(Decimal(config.MONEY_ROUNDING_STEP), rounding=ROUND_HALF_UP)


def compute_top_up(top_up_usd: Decimal, row: ChargeRateItem) -> TopUpExample:
    """Service charge on the top-up, GST on top-up + service charge, total in US$ and rupees.

    Each amount is rounded to the cent before the next step, as an invoice would show it.
    """
    service = _round_money(top_up_usd * Decimal(str(row.service_charge_percent)) / 100)
    gst_base = top_up_usd + service
    gst = _round_money(gst_base * Decimal(str(row.gst_percent)) / 100)
    total = gst_base + gst
    total_inr = _round_money(total * Decimal(str(row.usd_to_inr_rate)))
    return TopUpExample(
        top_up_usd=float(top_up_usd),
        service_charge_percent=row.service_charge_percent,
        service_charge_usd=float(service),
        gst_percent=row.gst_percent,
        gst_base_usd=float(gst_base),
        gst_usd=float(gst),
        total_usd=float(total),
        total_inr=float(total_inr),
        usd_to_inr_rate=row.usd_to_inr_rate,
        effective_date=row.effective_date,
    )


def find_row_in_effect(rows: list[ChargeRateItem], today: date) -> ChargeRateItem | None:
    """The latest row whose date has come."""
    started = [row for row in rows if row.effective_date <= today]
    return max(started, key=lambda row: row.effective_date) if started else None


def _to_items(records: list[dict[str, Any]]) -> list[ChargeRateItem]:
    return sorted((ChargeRateItem(**record) for record in records), key=lambda row: row.effective_date)


def _to_record(row: ChargeRateItem) -> dict[str, Any]:
    return {**row.model_dump(), "effective_date": row.effective_date.isoformat()}


class ChargesService:
    def __init__(self, services: Services) -> None:
        self.repository = ChargesRepository(services.db)

    async def _load(self) -> dict[str, Any]:
        record = await self.repository.get()
        if record is None:
            record = {"rows": [dict(row) for row in config.DEFAULT_CHARGES], "updated_by": None, "updated_at": None}
            await self.repository.save(record)
        return record

    async def get_row_in_effect(self) -> ChargeRateItem | None:
        """The row that prices a top-up made today."""
        return find_row_in_effect(_to_items((await self._load())["rows"]), get_today())

    async def get_charges(self) -> ChargesRead:
        return self._to_read(await self._load())

    async def update_charges(self, body: ChargesUpdate, updated_by: str | None) -> ChargesRead:
        today = get_today()
        stored = _to_items((await self._load())["rows"])
        locked = [row for row in stored if row.effective_date <= today]
        rows = sorted(body.rows, key=lambda row: row.effective_date)

        dates = [row.effective_date for row in rows]
        if len(set(dates)) != len(dates):
            raise AppError(422, "duplicate_effective_date", "Two rows have the same effective date.")
        missing = [row for row in locked if row not in rows]
        if missing:
            raise AppError(
                422,
                "locked_row_changed",
                f"The row effective {missing[0].effective_date.isoformat()} is already in effect and can't be "
                "changed or removed. Add a new row instead.",
            )
        for row in rows:
            if row not in locked and row.effective_date < today:
                raise AppError(
                    422,
                    "effective_date_in_past",
                    f"A new or changed row must take effect on {today.isoformat()} or later.",
                )
        if find_row_in_effect(rows, today) is None:
            raise AppError(422, "no_row_in_effect", f"One row must take effect on {today.isoformat()} or earlier.")

        record = {"rows": [_to_record(row) for row in rows], "updated_by": updated_by, "updated_at": get_utc_now()}
        await self.repository.save(record)
        return self._to_read(record)

    def _to_read(self, record: dict[str, Any]) -> ChargesRead:
        today = get_today()
        rows = _to_items(record.get("rows") or [])
        in_effect = find_row_in_effect(rows, today)
        return ChargesRead(
            rows=[
                ChargeRateRead(
                    **row.model_dump(),
                    is_locked=row.effective_date <= today,
                    is_in_effect=row == in_effect,
                )
                for row in rows
            ],
            today=today,
            in_effect_example=(
                compute_top_up(Decimal(config.CHARGES_EXAMPLE_TOP_UP_USD), in_effect) if in_effect else None
            ),
            updated_by=record.get("updated_by"),
            updated_at=record.get("updated_at"),
        )
