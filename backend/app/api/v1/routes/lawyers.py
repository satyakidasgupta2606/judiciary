from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, File, Response, UploadFile, status

from app import config
from app.deps import AdminUser, AppServices, CurrentUser
from app.repositories.lawyers import LawyerRepository
from app.repositories.states import StateRepository
from app.schemas.lawyers import LawyerCreate, LawyerRead, LawyerUpdate
from app.services.lawyers import LawyerService

router = APIRouter(prefix="/lawyers", tags=["lawyers"])


def _service(services: AppServices) -> LawyerService:
    return LawyerService(LawyerRepository(services.db), StateRepository(services.db))


@router.get("", response_model=list[LawyerRead], summary="Advocates to pick on a case (Master -> Advocates)")
async def list_lawyers(services: AppServices, user: CurrentUser) -> list[LawyerRead]:  # noqa: ARG001
    return await LawyerService(LawyerRepository(services.db)).list_lawyers()


@router.post("", response_model=LawyerRead, status_code=status.HTTP_201_CREATED, summary="Add an advocate (admins)")
async def add_lawyer(body: LawyerCreate, services: AppServices, user: AdminUser) -> LawyerRead:
    return await _service(services).add_lawyer(body, user.email)


@router.put("/{lawyer_id}", response_model=LawyerRead, summary="Edit an advocate (admins)")
async def update_lawyer(lawyer_id: str, body: LawyerUpdate, services: AppServices, user: AdminUser) -> LawyerRead:
    return await _service(services).update_lawyer(lawyer_id, body, user.email)


@router.delete(
    "/{lawyer_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove an advocate from the list (admins); cases that list them keep them",
)
async def delete_lawyer(lawyer_id: str, services: AppServices, user: AdminUser) -> Response:  # noqa: ARG001
    await LawyerService(LawyerRepository(services.db)).delete_lawyer(lawyer_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put("/{lawyer_id}/photo", response_model=LawyerRead, summary="Set an advocate's photo (admins)")
async def set_lawyer_photo(
    lawyer_id: str,
    photo: Annotated[UploadFile, File(description="JPEG, PNG or WebP, at most 2 MB")],
    services: AppServices,
    user: AdminUser,
) -> LawyerRead:
    """Shown, gently animated and marked AI, while the AI advocate speaks for them in a hearing."""
    data = await photo.read(config.ADVOCATE_PHOTO_MAX_BYTES + 1)
    content_type = (photo.content_type or "").split(";")[0].strip().lower()
    return await _service(services).set_photo(services.blob_store, lawyer_id, data, content_type, user.email)


@router.delete("/{lawyer_id}/photo", response_model=LawyerRead, summary="Remove an advocate's photo (admins)")
async def delete_lawyer_photo(lawyer_id: str, services: AppServices, user: AdminUser) -> LawyerRead:  # noqa: ARG001
    return await _service(services).delete_photo(services.blob_store, lawyer_id)


@router.get(
    "/{lawyer_id}/photo",
    response_class=Response,
    responses={200: {"content": {"image/*": {}}}},
    summary="An advocate's photo (Master -> Advocates)",
)
async def get_lawyer_photo(lawyer_id: str, services: AppServices, user: AdminUser) -> Response:  # noqa: ARG001
    data, content_type = await _service(services).photo(services.blob_store, lawyer_id)
    return Response(data, media_type=content_type, headers={"Cache-Control": "private, no-store"})
