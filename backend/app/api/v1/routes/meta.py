from __future__ import annotations

from fastapi import APIRouter

from app.deps import AppServices, CurrentUser
from app.schemas.meta import MetaRead
from app.services.account import build_meta

router = APIRouter(tags=["meta"])


@router.get("/meta", response_model=MetaRead, summary="Categories, courts, models and limits for the UI")
async def get_meta(services: AppServices, user: CurrentUser) -> MetaRead:  # noqa: ARG001 -- signed-in users only
    return await build_meta(services)
