from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Query, status

from app import config
from app.deps import ActiveCase, AppServices, CurrentUser
from app.repositories.cases import CaseRepository
from app.repositories.lawyers import LawyerRepository
from app.schemas.cases import CaseCreate, CaseRead, CaseUpdate
from app.schemas.common import Page
from app.services.cases import CaseService

router = APIRouter(prefix="/cases", tags=["cases"])


def get_case_service(services: AppServices) -> CaseService:
    return CaseService(CaseRepository(services.db), services.blob_store, LawyerRepository(services.db))


CaseServiceDependency = Annotated[CaseService, Depends(get_case_service)]


@router.get("", response_model=Page[CaseRead], summary="List / search cases")
async def list_cases(
    service: CaseServiceDependency,
    user: CurrentUser,  # noqa: ARG001 -- signed-in users only
    query: Annotated[str, Query(max_length=config.CASE_SEARCH_QUERY_MAX_CHARS)] = "",
    limit: Annotated[int, Query(ge=1, le=config.CASE_PAGE_SIZE_MAX)] = config.CASE_PAGE_SIZE_DEFAULT,
    cursor: Annotated[str | None, Query(max_length=config.CASE_CURSOR_MAX_CHARS)] = None,
) -> Page[CaseRead]:
    return await service.search_cases(query, limit, cursor)


@router.post("", response_model=CaseRead, status_code=status.HTTP_201_CREATED, summary="Create a case")
async def create_case(body: CaseCreate, service: CaseServiceDependency, user: CurrentUser) -> CaseRead:  # noqa: ARG001
    return await service.create_case(body)


@router.get("/{case_id}", response_model=CaseRead, summary="Get a case")
async def get_case(case: ActiveCase, service: CaseServiceDependency) -> CaseRead:
    return await service.get_case(case.id)


@router.put("/{case_id}", response_model=CaseRead, summary="Update a case (not its case number)")
async def update_case(body: CaseUpdate, case: ActiveCase, service: CaseServiceDependency) -> CaseRead:
    return await service.update_case(case.id, body)
