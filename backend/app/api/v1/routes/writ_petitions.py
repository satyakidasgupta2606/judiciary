"""Case -> New Writ Petition: default prompts, draft (a job), search, read, delete."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Query, status

from app import config
from app.deps import ActiveCase, AppServices, CurrentUser, RequireLlmQuota
from app.schemas.jobs import JobRead
from app.schemas.writ_petitions import WritPetitionCreate, WritPetitionRead, WritPetitionSummary, WritSection
from app.services.writ_petitions import WritPetitionService, default_sections

from ._util import IdempotencyKey, to_job_read

router = APIRouter(tags=["writ-petitions"])
PetitionId = Annotated[
    str,
    Path(
        min_length=config.RESOURCE_ID_MIN_CHARS,
        max_length=config.RESOURCE_ID_MAX_CHARS,
        pattern=config.RESOURCE_ID_PATTERN,
    ),
]


@router.get(
    "/writ-petition-prompts",
    response_model=list[WritSection],
    summary="The default prompt of each section (Role, Task, Inputs, Strict Rules), in order",
)
async def get_writ_petition_prompts(user: CurrentUser) -> list[WritSection]:
    del user  # signed in only
    return default_sections()


@router.get(
    "/cases/{case_id}/writ-petitions",
    response_model=list[WritPetitionSummary],
    summary="This case's writ petitions, newest first; q: words that must all appear",
)
async def search_writ_petitions(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    q: Annotated[str, Query(max_length=config.WRIT_PETITION_SEARCH_MAX_CHARS)] = "",
) -> list[WritPetitionSummary]:
    return await WritPetitionService(services, case, user).search(q)


@router.post(
    "/cases/{case_id}/writ-petitions",
    response_model=JobRead,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[RequireLlmQuota],
    summary="Create Petition: scan the inputs, draft each section, save the PDF (poll the job)",
)
async def create_writ_petition(
    body: WritPetitionCreate,
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    idempotency_key: IdempotencyKey = None,
) -> JobRead:
    return to_job_read(await WritPetitionService(services, case, user).start(body, idempotency_key))


@router.get("/cases/{case_id}/writ-petitions/{petition_id}", response_model=WritPetitionRead, summary="One petition")
async def get_writ_petition(
    petition_id: PetitionId, case: ActiveCase, services: AppServices, user: CurrentUser
) -> WritPetitionRead:
    return await WritPetitionService(services, case, user).get(petition_id)


@router.delete(
    "/cases/{case_id}/writ-petitions/{petition_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a petition and its PDF",
)
async def delete_writ_petition(
    petition_id: PetitionId, case: ActiveCase, services: AppServices, user: CurrentUser
) -> None:
    await WritPetitionService(services, case, user).delete(petition_id)
