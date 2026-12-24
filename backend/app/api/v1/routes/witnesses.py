from __future__ import annotations

from fastapi import APIRouter, Response, status

from app.deps import AppServices, CurrentUser
from app.repositories.cases import CaseRepository
from app.repositories.states import StateRepository
from app.repositories.witnesses import WitnessRepository
from app.schemas.witnesses import WitnessCreate, WitnessRead
from app.services.witnesses import WitnessService

router = APIRouter(prefix="/cases/{case_id}/witnesses", tags=["witnesses"])


def _service(services: AppServices) -> WitnessService:
    return WitnessService(WitnessRepository(services.db), CaseRepository(services.db), StateRepository(services.db))


@router.get("", response_model=list[WitnessRead], summary="The case's witnesses (Court Room -> Witness)")
async def list_witnesses(case_id: str, services: AppServices, user: CurrentUser) -> list[WitnessRead]:  # noqa: ARG001
    return await _service(services).list_witnesses(case_id)


@router.post("", response_model=WitnessRead, status_code=status.HTTP_201_CREATED, summary="Add a witness")
async def add_witness(case_id: str, body: WitnessCreate, services: AppServices, user: CurrentUser) -> WitnessRead:
    return await _service(services).add_witness(case_id, body, user.email)


@router.put("/{witness_id}", response_model=WitnessRead, summary="Edit a witness")
async def update_witness(
    case_id: str, witness_id: str, body: WitnessCreate, services: AppServices, user: CurrentUser
) -> WitnessRead:
    return await _service(services).update_witness(case_id, witness_id, body, user.email)


@router.delete("/{witness_id}", status_code=status.HTTP_204_NO_CONTENT, summary="Remove a witness")
async def delete_witness(case_id: str, witness_id: str, services: AppServices, user: CurrentUser) -> Response:  # noqa: ARG001
    await _service(services).delete_witness(case_id, witness_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
