from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.routes import (
    analyses,
    cases,
    charges,
    documents,
    health,
    jobs,
    lawyers,
    meta,
    models,
    payments,
    states,
    turns,
    users,
)

api_router = APIRouter()
for module in (
    health,
    meta,
    users,
    models,
    charges,
    lawyers,
    states,
    payments,
    cases,
    documents,
    turns,
    analyses,
    jobs,
):
    api_router.include_router(module.router)
