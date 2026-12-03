"""Shared FastAPI dependencies: services, current user, the case in the path."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Annotated, Any

from fastapi import Depends, Path, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app import config
from app.core.environment import is_local_environment
from app.core.errors import AppError
from app.domain.paths import build_case_prefix
from app.infra.container import Services
from app.repositories.cases import CaseRepository

_bearer_scheme = HTTPBearer(auto_error=False)

logger = logging.getLogger(__name__)


def get_services(request: Request) -> Services:
    services: Services = request.app.state.services
    return services


AppServices = Annotated[Services, Depends(get_services)]


@dataclass(frozen=True)
class User:
    id: str
    email: str | None


def get_refusal_reason(email: str | None, verified: bool) -> str | None:
    """Why an account may not use the app, or None if it may."""
    if config.SHOULD_REQUIRE_VERIFIED_EMAIL and not verified:
        return "email_not_verified"
    if not (config.AUTH_ALLOWED_EMAILS or config.AUTH_ALLOWED_EMAIL_DOMAINS):
        # staging/prod refuse to start without an allowlist
        return None if is_local_environment() else "no_allowlist_outside_local"
    if not email:
        return "no_email_on_account"
    email = email.lower()
    if email in config.AUTH_ALLOWED_EMAILS or email.rsplit("@", 1)[-1] in config.AUTH_ALLOWED_EMAIL_DOMAINS:
        return None
    return "email_not_on_allowlist"


def get_current_user(
    services: AppServices,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer_scheme)],
) -> User:
    """Verify the Firebase ID token on every request.

    Plain `def`: firebase-admin's verify_id_token is blocking (it may fetch
    Google's public keys), so FastAPI runs this in the threadpool."""
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise AppError(401, "unauthorized", "Sign in to continue.", headers={"WWW-Authenticate": "Bearer"})
    try:
        claims = services.verify_token(credentials.credentials)
    except Exception as error:
        # The reason (wrong project, expired, clock skew, ...) goes to the server log only,
        # never to the client; the token itself is never logged.
        logger.warning(
            "ID token rejected",
            extra={"fields": {"reason": type(error).__name__, "detail": str(error)[: config.LOG_DETAIL_MAX_CHARS]}},
        )
        raise AppError(
            401,
            "invalid_token",
            "Your session has expired. Please sign in again.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from error
    email = claims.get("email")
    reason = get_refusal_reason(email, bool(claims.get("email_verified")))
    if reason is not None:
        # Server log only: the rule that refused the account and the settings in force (no email).
        logger.warning(
            "Account refused",
            extra={
                "fields": {
                    "reason": reason,
                    "environment": config.ENVIRONMENT,
                    "allowed_email_count": len(config.AUTH_ALLOWED_EMAILS),
                    "allowed_domains": config.AUTH_ALLOWED_EMAIL_DOMAINS,
                    "should_require_verified_email": config.SHOULD_REQUIRE_VERIFIED_EMAIL,
                }
            },
        )
        raise AppError(403, "not_allowed", "This account is not allowed to use this application.")
    return User(id=str(claims["uid"]), email=email)


CurrentUser = Annotated[User, Depends(get_current_user)]


def is_admin(email: str | None) -> bool:
    """AUTH_ADMIN_EMAILS lists the admins; with none listed, every user is an admin locally only."""
    if not config.AUTH_ADMIN_EMAILS:
        return is_local_environment()
    return bool(email) and str(email).lower() in config.AUTH_ADMIN_EMAILS


def require_admin(user: CurrentUser) -> User:
    if not is_admin(user.email):
        raise AppError(403, "admin_required", "Only administrators can do this.")
    return user


AdminUser = Annotated[User, Depends(require_admin)]


@dataclass(frozen=True)
class CaseContext:
    id: str
    case_number: str
    prefix: str  # case folder under DOCUMENTS_ROOT: <court>/<case-id>
    record: dict[str, Any]


async def get_active_case(
    case_id: Annotated[str, Path(min_length=1, max_length=config.CASE_ID_PATH_MAX_CHARS)],
    services: AppServices,
    user: CurrentUser,  # noqa: ARG001 -- ensures auth runs before the lookup
) -> CaseContext:
    record = await CaseRepository(services.db).get(case_id)
    if record is None:
        raise AppError(404, "case_not_found", "Case not found.")
    return CaseContext(
        id=case_id,
        case_number=str(record["case_number"]),
        prefix=build_case_prefix(record["court"], case_id),
        record=record,
    )


ActiveCase = Annotated[CaseContext, Depends(get_active_case)]


def require_llm_quota(services: AppServices, user: CurrentUser) -> None:
    services.llm_rate_limiter.check(user.id)


RequireLlmQuota = Depends(require_llm_quota)
