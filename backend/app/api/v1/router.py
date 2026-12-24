from __future__ import annotations

from fastapi import APIRouter

from app.api.v1.routes import (
    analyses,
    cases,
    charges,
    court_room,
    documents,
    health,
    jobs,
    join,
    judges,
    lawyers,
    meta,
    models,
    payments,
    roster,
    states,
    turns,
    users,
    witness_link,
    witnesses,
    writ_petitions,
)

api_router = APIRouter()
for module in (
    health,
    meta,
    users,
    models,
    charges,
    lawyers,
    judges,
    states,
    roster,
    court_room,
    join,
    payments,
    cases,
    witnesses,
    witness_link,
    documents,
    turns,
    analyses,
    writ_petitions,
    jobs,
):
    api_router.include_router(module.router)
