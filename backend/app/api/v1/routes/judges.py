from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Response, UploadFile, status

from app import config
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
    await _service(services).delete_judge(judge_id, services.blob_store)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{judge_id}/photo", response_model=JudgeRead, summary="Set a judge's photo (admins)")
async def set_judge_photo(
    judge_id: str,
    photo: Annotated[UploadFile, File(description="JPEG, PNG or WebP, at most 2 MB")],
    services: AppServices,
    user: AdminUser,
) -> JudgeRead:
    data = await photo.read(config.ADVOCATE_PHOTO_MAX_BYTES + 1)
    content_type = (photo.content_type or "").split(";")[0].strip().lower()
    return await _service(services).set_photo(services.blob_store, judge_id, data, content_type, user.email)


@router.delete("/{judge_id}/photo", response_model=JudgeRead, summary="Remove a judge's photo (admins)")
async def delete_judge_photo(judge_id: str, services: AppServices, user: AdminUser) -> JudgeRead:  # noqa: ARG001
    return await _service(services).delete_photo(services.blob_store, judge_id)


@router.get(
    "/{judge_id}/photo",
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}},
    summary="A judge's photo (Master -> Judges)",
)
async def get_judge_photo(judge_id: str, services: AppServices, user: AdminUser) -> Response:  # noqa: ARG001
    data, content_type = await _service(services).photo(services.blob_store, judge_id)
    return Response(data, media_type=content_type, headers={"Cache-Control": "private, no-store"})
