from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Query, status

from app import config
from app.deps import AppServices, CurrentUser
from app.schemas.users import ProfileUpdate, UsageSummaryRead, UserRead
from app.services import account

router = APIRouter(prefix="/me", tags=["users"])


@router.get("", response_model=UserRead, summary="The signed-in user")
async def get_me(services: AppServices, user: CurrentUser) -> UserRead:
    return await account.get_user(services, user)


@router.put("/profile", response_model=UserRead, summary="Save the signed-in user's profile (after sign-up)")
async def update_profile(body: ProfileUpdate, services: AppServices, user: CurrentUser) -> UserRead:
    return await account.update_profile(services, user, body.full_name)


@router.get("/usage", response_model=UsageSummaryRead, summary="Token usage totals and recent calls")
async def get_usage(
    services: AppServices,
    user: CurrentUser,
    limit: Annotated[int, Query(ge=1, le=config.USAGE_PAGE_SIZE_MAX)] = config.USAGE_PAGE_SIZE_DEFAULT,
) -> UsageSummaryRead:
    return await account.get_usage_summary(services, user, limit)


@router.delete("/usage", status_code=status.HTTP_204_NO_CONTENT, summary="Clear the usage log")
async def delete_usage(services: AppServices, user: CurrentUser) -> None:
    await account.delete_usage(services, user)
