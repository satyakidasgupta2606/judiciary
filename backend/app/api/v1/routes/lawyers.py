from __future__ import annotations

from fastapi import APIRouter, Response, status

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
