from __future__ import annotations

from fastapi import APIRouter

from app.deps import AdminUser, AppServices
from app.schemas.charges import ChargesRead, ChargesUpdate
from app.services.charges import ChargesService

router = APIRouter(prefix="/charges", tags=["charges"])


@router.get("", response_model=ChargesRead, summary="Charges added to balance top-ups (admins)")
async def get_charges(services: AppServices, user: AdminUser) -> ChargesRead:  # noqa: ARG001
    return await ChargesService(services).get_charges()


@router.put("", response_model=ChargesRead, summary="Replace the charges schedule (admins)")
async def update_charges(body: ChargesUpdate, services: AppServices, user: AdminUser) -> ChargesRead:
    return await ChargesService(services).update_charges(body, user.email)
