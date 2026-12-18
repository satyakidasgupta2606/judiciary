from __future__ import annotations

from fastapi import APIRouter

from app.deps import AppServices, SignedInUser
from app.schemas.meta import MetaRead
from app.services.account import build_meta

router = APIRouter(tags=["meta"])


@router.get("/meta", response_model=MetaRead, summary="Categories, courts, models and limits for the UI")
async def get_meta(services: AppServices, user: SignedInUser) -> MetaRead:  # noqa: ARG001
    # Any signed-in account with a verified email: the hearing page's judges and advocates need
    # the ranges and model choices for their Retrieval settings (nothing here is private).
    return await build_meta(services)
