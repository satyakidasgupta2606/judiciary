"""Master -> Charges: the service charge, GST and exchange rate added to balance top-ups."""

from __future__ import annotations

from datetime import date

from pydantic import BaseModel, Field

from app import config
from app.schemas.common import ReadModel


class ChargeRateItem(BaseModel):
    service_charge_percent: float = Field(ge=0, le=config.CHARGE_PERCENT_MAX)
    gst_percent: float = Field(ge=0, le=config.CHARGE_PERCENT_MAX, description="On the top-up plus the service charge")
    usd_to_inr_rate: float = Field(gt=0, le=config.USD_TO_INR_RATE_MAX, description="Rupees per US$")
    effective_date: date


class ChargesUpdate(BaseModel):
    rows: list[ChargeRateItem] = Field(min_length=1, max_length=config.CHARGES_ROW_MAX_COUNT)


class ChargeRateRead(ReadModel):
    service_charge_percent: float
    gst_percent: float
    usd_to_inr_rate: float
    effective_date: date
    is_locked: bool = Field(description="Its date has come: it may have priced payments, so it can't change")
    is_in_effect: bool = Field(description="The row used for payments today")


class TopUpExample(ReadModel):
    """What one top-up costs under a row; amounts rounded to the cent / paisa at each step."""

    top_up_usd: float
    service_charge_percent: float
    service_charge_usd: float
    gst_percent: float
    gst_base_usd: float = Field(description="The top-up plus the service charge: what GST is charged on")
    gst_usd: float
    total_usd: float
    total_inr: float
    usd_to_inr_rate: float
    effective_date: date


class ChargesRead(ReadModel):
    rows: list[ChargeRateRead] = Field(description="Oldest first")
    today: date = Field(description="Today in the app's timezone: new or changed rows start on it or later")
    in_effect_example: TopUpExample | None
    updated_by: str | None = None
    updated_at: str | None = None
