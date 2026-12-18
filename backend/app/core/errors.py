"""One error envelope for every failure: {code, message, details, request_id}."""

from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from google.api_core.exceptions import ResourceExhausted
from starlette.exceptions import HTTPException as StarletteHTTPException

from app import config

logger = logging.getLogger(__name__)


class AppError(HTTPException):
    """Domain error with a stable machine-readable `code` the client can branch on."""

    def __init__(
        self,
        status_code: int,
        code: str,
        message: str,
        details: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        super().__init__(status_code, {"code": code, "message": message, "details": details}, headers)


def not_found(what: str) -> AppError:
    return AppError(404, "not_found", f"{what} not found.")


def _build_error_response(request: Request, status: int, code: str, message: str, details: Any = None) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    # Set the header here too: the catch-all 500 handler runs outside RequestIdMiddleware.
    return JSONResponse(
        status_code=status,
        content={"code": code, "message": message, "details": details, "request_id": request_id},
        headers={"X-Request-ID": request_id} if request_id else None,
    )


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(StarletteHTTPException)
    async def http_error(request: Request, error: StarletteHTTPException) -> JSONResponse:
        if isinstance(error.detail, dict):
            code = error.detail.get("code", config.ERROR_CODES.get(error.status_code, "http_error"))
            message = error.detail.get("message", "")
            details = error.detail.get("details")
        else:
            code, message, details = config.ERROR_CODES.get(error.status_code, "http_error"), str(error.detail), None
        resp = _build_error_response(request, error.status_code, code, message, details)
        if error.headers:
            resp.headers.update(error.headers)
        return resp

    @app.exception_handler(RequestValidationError)
    async def validation_error(request: Request, error: RequestValidationError) -> JSONResponse:
        fields = [{"loc": list(item["loc"]), "message": item["msg"], "type": item["type"]} for item in error.errors()]
        return _build_error_response(request, 422, "validation_error", "Some fields are invalid.", fields)

    @app.exception_handler(ResourceExhausted)
    async def database_quota(request: Request, _exc: ResourceExhausted) -> JSONResponse:
        # Firestore's daily free quota (Spark plan) is used up: say so instead of "Something went wrong".
        logger.warning("Firestore quota exceeded")
        return _build_error_response(request, 503, "database_quota", config.DATABASE_QUOTA_MESSAGE)

    @app.exception_handler(Exception)
    async def unexpected_error(request: Request, _exc: Exception) -> JSONResponse:
        logger.exception("Unhandled error")  # full trace in logs only
        return _build_error_response(request, 500, "internal_error", "Something went wrong. Please try again.")
