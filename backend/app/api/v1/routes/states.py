from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.deps import AdminUser, AppServices, CurrentUser
from app.repositories.states import StateRepository
from app.schemas.states import StateCreate, StateRead
from app.services.states import StateService

router = APIRouter(prefix="/states", tags=["states"])


@router.get("", response_model=list[StateRead], summary="States and union territories (Master -> States)")
async def list_states(services: AppServices, user: CurrentUser) -> list[StateRead]:  # noqa: ARG001
    return await StateService(StateRepository(services.db)).list_states()


@router.post("", response_model=StateRead, status_code=status.HTTP_201_CREATED, summary="Add a state (admins)")
async def add_state(body: StateCreate, services: AppServices, user: AdminUser) -> StateRead:  # noqa: ARG001
    return await StateService(StateRepository(services.db)).add_state(body)


@router.delete(
    "/{state_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Remove a state (admins); advocates that name it keep it",
)
async def delete_state(state_id: str, services: AppServices, user: AdminUser) -> Response:  # noqa: ARG001
    await StateService(StateRepository(services.db)).delete_state(state_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
