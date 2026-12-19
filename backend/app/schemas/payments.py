"""Payment: the balance, what AI steps cost, top-ups through Razorpay."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field

from app import config
from app.schemas.charges import TopUpExample
from app.schemas.common import ReadModel
from app.schemas.models import BillingName, ModelTypeName

PaymentStatus = Literal["created", "paid", "failed"]
ChoosableIn = Literal["model_picker", "rank_passages_with", "fixed", "not_used"]


class AmountRangeRead(ReadModel):
    min: float
    max: float
    default: float


class CostRead(ReadModel):
    """One enabled model's actual price, deducted from the balance as it is used."""

    model_id: str
    label: str
    model_type: ModelTypeName
    billing: BillingName
    input_usd_per_million_tokens: float | None
    output_usd_per_million_tokens: float | None
    input_audio_usd_per_million_tokens: float | None = Field(default=None, description="Live Voice only")
    input_video_usd_per_million_tokens: float | None = Field(default=None, description="Live Voice only")
    output_audio_usd_per_million_tokens: float | None = Field(default=None, description="Live Voice only")
    price_usd: float | None = Field(description="Per-search billing: US$ for search_count searches")
    search_count: int | None
    is_free: bool
    choosable_in: ChoosableIn = Field(
        description="model_picker / rank_passages_with: the user picks it; fixed: always used (the embedding "
        "the documents were indexed with); not_used: an Embed model the documents were not indexed with"
    )
    is_in_use: bool = Field(description="Fixed models in use now; picked models are marked by the app")


class PaymentSummaryRead(ReadModel):
    balance_usd: float
    is_blocked: bool = Field(description="AI work is refused until a top-up")
    is_configured: bool = Field(description="Razorpay keys are set on the server")
    top_up: AmountRangeRead
    costs: list[CostRead]


class TopUpCreate(BaseModel):
    amount_usd: float = Field(ge=config.TOP_UP_USD_RANGE[0], le=config.TOP_UP_USD_RANGE[1])


class PaymentRead(ReadModel):
    id: str
    status: PaymentStatus
    amount_usd: float = Field(description="Added to the balance")
    service_charge_usd: float
    gst_usd: float
    total_usd: float
    total_inr: float
    usd_to_inr_rate: float
    razorpay_order_id: str
    razorpay_payment_id: str | None = None
    failure_reason: str | None = None
    created_at: str
    paid_at: str | None = None


class PaymentOrderRead(ReadModel):
    """What Razorpay Checkout needs to open for this top-up."""

    payment: PaymentRead
    key_id: str
    order_id: str
    amount_paise: int
    currency: str
    name: str
    description: str
    prefill_email: str | None


class PaymentVerify(BaseModel):
    """Razorpay Checkout's success handler fields."""

    razorpay_order_id: str = Field(min_length=1, max_length=config.RAZORPAY_ID_MAX_CHARS)
    razorpay_payment_id: str = Field(min_length=1, max_length=config.RAZORPAY_ID_MAX_CHARS)
    razorpay_signature: str = Field(min_length=1, max_length=config.RAZORPAY_SIGNATURE_MAX_CHARS)


class PaymentFailure(BaseModel):
    reason: str = Field(default="", max_length=config.LOG_DETAIL_MAX_CHARS)


QuoteRead = TopUpExample
