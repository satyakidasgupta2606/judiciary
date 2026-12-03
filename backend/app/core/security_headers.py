"""Security headers on every response: the API's and the frontend's (React + FastAPI §11.2)."""

from __future__ import annotations

from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response

from app import config


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    def __init__(self, app: object, *, hsts: bool) -> None:
        super().__init__(app)  # type: ignore[arg-type]
        self._hsts = hsts

    async def dispatch(self, request: Request, call_next: RequestResponseEndpoint) -> Response:
        response = await call_next(request)
        headers = response.headers
        path = request.url.path
        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        headers.setdefault("X-Frame-Options", "DENY")
        if path in (config.API_DOCS_URL, config.OPENAPI_URL):
            pass  # Swagger UI (local only) loads its own scripts
        elif path.startswith(config.API_PREFIX):
            headers.setdefault("Content-Security-Policy", config.API_CSP)
        else:
            headers.setdefault("Content-Security-Policy", config.FRONTEND_CSP)
            headers.setdefault("Permissions-Policy", config.PERMISSIONS_POLICY)
        if self._hsts:
            headers.setdefault("Strict-Transport-Security", config.HSTS_HEADER_VALUE)
        return response
