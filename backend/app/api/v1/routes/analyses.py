from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Path, Query, status
from fastapi.responses import Response

from app import config
from app.deps import ActiveCase, AppServices, CurrentUser, RequireLlmQuota
from app.schemas.analyses import AnalysisCreate, AnalysisRead, JudgementRead
from app.schemas.jobs import JobRead
from app.services.analysis import AnalysisService

from ._util import IdempotencyKey, build_file_response, to_job_read

router = APIRouter(prefix="/cases/{case_id}", tags=["analyses"])
AnalysisId = Annotated[
    str,
    Path(
        min_length=config.RESOURCE_ID_MIN_CHARS,
        max_length=config.RESOURCE_ID_MAX_CHARS,
        pattern=config.RESOURCE_ID_PATTERN,
    ),
]


@router.get("/judgements", response_model=list[JudgementRead], summary="Judgement PDFs available to analyse")
async def list_judgements(case: ActiveCase, services: AppServices, user: CurrentUser) -> list[JudgementRead]:
    return await AnalysisService(services, case, user).list_judgements()


@router.get("/analyses", response_model=list[AnalysisRead], summary="Your saved analyses of one judgement")
async def list_analyses(
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    judgement_filename: Annotated[str, Query(min_length=1, max_length=config.REQUESTED_FILENAME_MAX_CHARS)],
) -> list[AnalysisRead]:
    return await AnalysisService(services, case, user).list_analyses(judgement_filename)


@router.post(
    "/analyses",
    response_model=JobRead,
    status_code=status.HTTP_202_ACCEPTED,
    dependencies=[RequireLlmQuota],
    summary="Start analysing a judgement (poll the returned job)",
)
async def create_analysis(
    body: AnalysisCreate,
    case: ActiveCase,
    services: AppServices,
    user: CurrentUser,
    idempotency_key: IdempotencyKey = None,
) -> JobRead:
    service = AnalysisService(services, case, user)
    job = await service.start_analysis(body, idempotency_key)
    return to_job_read(job)


@router.get("/analyses/{analysis_id}", response_model=AnalysisRead, summary="Get one analysis")
async def get_analysis(
    analysis_id: AnalysisId, case: ActiveCase, services: AppServices, user: CurrentUser
) -> AnalysisRead:
    return await AnalysisService(services, case, user).get_analysis(analysis_id)


@router.delete("/analyses/{analysis_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete one analysis")
async def delete_analysis(analysis_id: AnalysisId, case: ActiveCase, services: AppServices, user: CurrentUser) -> None:
    await AnalysisService(services, case, user).delete_analysis(analysis_id)


@router.get("/analyses/{analysis_id}/pdf", summary="Download one analysis as a PDF")
async def get_analysis_pdf(
    analysis_id: AnalysisId, case: ActiveCase, services: AppServices, user: CurrentUser
) -> Response:
    data, filename = await AnalysisService(services, case, user).render_pdf(analysis_id)
    return build_file_response(data, filename, "application/pdf")
