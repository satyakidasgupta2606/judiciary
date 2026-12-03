from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.deps import AdminUser, AppServices
from app.schemas.models import ModelCreate, ModelDetailRead, ModelUpdate, ThinkingLevelsUpdate
from app.services.models import ModelService

router = APIRouter(prefix="/models", tags=["models"])


@router.get("", response_model=list[ModelDetailRead], summary="Every model, enabled or not (admins)")
async def list_models(services: AppServices, user: AdminUser) -> list[ModelDetailRead]:  # noqa: ARG001
    return await ModelService(services).list_models()


@router.post("", response_model=ModelDetailRead, status_code=status.HTTP_201_CREATED, summary="Add a model (admins)")
async def create_model(body: ModelCreate, services: AppServices, user: AdminUser) -> ModelDetailRead:  # noqa: ARG001
    return await ModelService(services).create_model(body)


@router.put("/{model_id}", response_model=ModelDetailRead, summary="Update a model (admins)")
async def update_model(
    model_id: str,
    body: ModelUpdate,
    services: AppServices,
    user: AdminUser,  # noqa: ARG001
) -> ModelDetailRead:
    return await ModelService(services).update_model(model_id, body)


@router.put(
    "/{model_id}/thinking-levels",
    response_model=ModelDetailRead,
    summary="Set a reasoning model's thinking levels (admins)",
)
async def update_thinking_levels(
    model_id: str, body: ThinkingLevelsUpdate, services: AppServices, user: AdminUser
) -> ModelDetailRead:
    return await ModelService(services).update_thinking_levels(model_id, body, user.email)


@router.delete(
    "/{model_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response, summary="Delete a model (admins)"
)
async def delete_model(model_id: str, services: AppServices, user: AdminUser) -> Response:  # noqa: ARG001
    await ModelService(services).delete_model(model_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
