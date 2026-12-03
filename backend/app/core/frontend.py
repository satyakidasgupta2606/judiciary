"""Serve the built React app from the API's own address (one server, no CORS, no proxy limits)."""

from __future__ import annotations

import logging

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.types import Scope

from app import config

logger = logging.getLogger(__name__)


class _AssetFiles(StaticFiles):
    """Vite's hashed files never change under the same name, so browsers may keep them for a year."""

    async def get_response(self, path: str, scope: Scope):  # type: ignore[no-untyped-def]
        response = await super().get_response(path, scope)
        if response.status_code == 200:
            response.headers["Cache-Control"] = config.ASSETS_CACHE_CONTROL
        return response


def mount_frontend(app: FastAPI) -> None:
    """Serve frontend/dist: its files as they are, and index.html for every other non-API path,
    so the browser's router handles /cases/... and reloads work. Call after the API routes."""
    dist = config.FRONTEND_DIST_DIR.resolve()
    index = dist / "index.html"
    if not index.is_file():
        logger.info("No frontend build found; serving the API only", extra={"fields": {"path": str(dist)}})
        return
    assets = dist / config.FRONTEND_ASSETS_PATH.strip("/")
    if assets.is_dir():
        app.mount(config.FRONTEND_ASSETS_PATH, _AssetFiles(directory=assets), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    async def serve_frontend(path: str) -> FileResponse:
        if path == config.API_PREFIX.strip("/") or path.startswith(config.API_PREFIX.strip("/") + "/"):
            raise StarletteHTTPException(404)  # unknown API path: the JSON error envelope, not the app
        candidate = (dist / path).resolve()
        if path and candidate.is_relative_to(dist) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(index, headers={"Cache-Control": config.INDEX_CACHE_CONTROL})
