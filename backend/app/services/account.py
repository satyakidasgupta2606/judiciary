"""Profile, usage metering and the static metadata the UI needs."""

from __future__ import annotations

from typing import Any

from app import config
from app.deps import User, is_admin
from app.infra.container import Services
from app.repositories.models import ModelRepository
from app.repositories.usage import UsageRepository
from app.repositories.users import UserRepository
from app.schemas.meta import MetaRead, RangeRead, VoicePresetRead
from app.schemas.users import UsageCallRead, UsageSummaryRead, UserRead
from app.services.billing import BillingService
from app.services.charges import ChargesService
from app.services.models import ModelService


async def build_meta(services: Services) -> MetaRead:
    models, default_model_id = await ModelService(services).list_options()
    return MetaRead(
        court_proceedings_category=config.COURT_PROCEEDINGS_CATEGORY,
        judgement_category=config.JUDGEMENT_CATEGORY,
        courts=list(config.COURT_OPTIONS),
        short_case_name_max_chars=config.SHORT_CASE_NAME_MAX_CHARS,
        models=models,
        default_model_id=default_model_id,
        rerank_models=await ModelService(services).list_rerank_options(),
        read_pages_models=await ModelService(services).list_read_pages_options(),
        chunk_count=RangeRead(
            min=config.CHUNK_COUNT_RANGE[0], max=config.CHUNK_COUNT_RANGE[1], default=config.CHUNK_COUNT_DEFAULT
        ),
        mmr_variety=RangeRead(
            min=config.MMR_VARIETY_RANGE_PCT[0],
            max=config.MMR_VARIETY_RANGE_PCT[1],
            default=config.MMR_VARIETY_DEFAULT_PCT,
        ),
        chunk_size_chars=RangeRead(
            min=config.CHUNK_SIZE_RANGE[0], max=config.CHUNK_SIZE_RANGE[1], default=config.CHUNK_SIZE_DEFAULT
        ),
        chunk_overlap_chars=RangeRead(
            min=config.CHUNK_OVERLAP_RANGE[0], max=config.CHUNK_OVERLAP_RANGE[1], default=config.CHUNK_OVERLAP_DEFAULT
        ),
        max_output_tokens=RangeRead(
            min=config.MAX_OUTPUT_TOKENS_RANGE[0],
            max=config.MAX_OUTPUT_TOKENS_RANGE[1],
            default=config.MAX_OUTPUT_TOKENS_DEFAULT,
        ),
        upload_max_bytes=config.UPLOAD_MAX_BYTES,
        analysis_passage_count=config.ANALYSIS_PASSAGE_COUNT,
        filed_by_categories=list(config.FILED_BY_CATEGORIES),
        audio_max_bytes=config.AUDIO_MAX_BYTES,
        live_voices=[
            VoicePresetRead(name=name, character=character) for name, character in config.LIVE_VOICE_PRESETS.items()
        ],
        transcribe_model_label=getattr(
            await ModelRepository(services.db).get_single_enabled_spec("transcribe"), "label", None
        ),
        causelist_types=list(config.ROSTER_CAUSELIST_TYPES),
        hearing_duration_minutes=RangeRead(
            min=config.ROSTER_DURATION_MINUTES_RANGE[0],
            max=config.ROSTER_DURATION_MINUTES_RANGE[1],
            default=config.ROSTER_DURATION_MINUTES_DEFAULT,
        ),
    )


def _to_user_read(user: User, profile: dict[str, Any]) -> UserRead:
    return UserRead(
        id=user.id,
        email=user.email,
        full_name=profile.get("full_name"),
        role=profile.get("role"),
        is_admin=is_admin(user.email),
    )


async def get_user(services: Services, user: User) -> UserRead:
    profile = await UserRepository(services.db).get(user.id) or {}
    return _to_user_read(user, profile)


async def update_profile(services: Services, user: User, full_name: str) -> UserRead:
    profile = await UserRepository(services.db).save_profile(user.id, email=user.email, full_name=full_name)
    return _to_user_read(user, profile)


async def get_usage_summary(services: Services, user: User, limit: int) -> UsageSummaryRead:
    repo = UsageRepository(services.db)
    totals = await repo.get_summary(user.id)
    recent_calls = await repo.list_recent_calls(user.id, limit)
    in_effect = await ChargesService(services).get_row_in_effect()
    input_tokens, output_tokens = int(totals.get("input_tokens", 0)), int(totals.get("output_tokens", 0))
    return UsageSummaryRead(
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        total_tokens=input_tokens + output_tokens,
        thinking_tokens=int(totals.get("thinking_tokens", 0)),
        call_count=int(totals.get("call_count", 0)),
        search_count=int(totals.get("search_count", 0)),
        cost_usd=int(totals.get("cost_micro_usd", 0)) / config.MICRO_USD_PER_USD,
        balance_usd=await BillingService(services, user.id).get_balance_usd(),
        usd_to_inr_rate=in_effect.usd_to_inr_rate if in_effect else None,
        recent_calls=[UsageCallRead.model_validate(call) for call in recent_calls],
    )


async def delete_usage(services: Services, user: User) -> None:
    await UsageRepository(services.db).delete_all_calls(user.id)
