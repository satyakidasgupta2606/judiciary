from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.deps import AdminUser, AppServices, CurrentUser
from app.repositories.judges import JudgeRepository
from app.schemas.judges import JudgeCreate, JudgeRead, JudgeUpdate
from app.services.judges import JudgeService

router = APIRouter(prefix="/judges", tags=["judges"])


def _service(services: AppServices) -> JudgeService:
    return JudgeService(JudgeRepository(services.db))


@router.get("", response_model=list[JudgeRead], summary="Judges (Master -> Judges)")
async def list_judges(services: AppServices, user: CurrentUser) -> list[JudgeRead]:  # noqa: ARG001
    return await _service(services).list_judges()


@router.post("", response_model=JudgeRead, status_code=status.HTTP_201_CREATED, summary="Add a judge (admins)")
async def add_judge(body: JudgeCreate, services: AppServices, user: AdminUser) -> JudgeRead:
    return await _service(services).add_judge(body, user.email)


@router.put("/{judge_id}", response_model=JudgeRead, summary="Edit a judge (admins)")
async def update_judge(judge_id: str, body: JudgeUpdate, services: AppServices, user: AdminUser) -> JudgeRead:
    return await _service(services).update_judge(judge_id, body, user.email)


@router.delete("/{judge_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Delete a judge (admins)")
async def delete_judge(judge_id: str, services: AppServices, user: AdminUser) -> Response:  # noqa: ARG001
    await _service(services).delete_judge(judge_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
