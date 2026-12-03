"""Startup checks on `app.config` (the checks live here; config.py holds constants only)."""

from __future__ import annotations

import logging

from app import config

logger = logging.getLogger(__name__)


def check_config() -> None:
    """Fail fast at startup when a setting is missing or unsafe; say which API keys are in use."""
    problems: list[str] = []
    if config.ENVIRONMENT not in config.ENVIRONMENTS:
        problems.append(f"ENVIRONMENT must be one of {', '.join(config.ENVIRONMENTS)}, not {config.ENVIRONMENT!r}.")
    missing = [name for name in config.REQUIRED_SETTINGS if not getattr(config, name)]
    if missing:
        problems.append(f"Missing required settings in backend/.env: {', '.join(missing)}.")
    if config.ENVIRONMENT in ("staging", "prod"):
        if not (config.AUTH_ALLOWED_EMAILS or config.AUTH_ALLOWED_EMAIL_DOMAINS):
            problems.append(
                "AUTH_ALLOWED_EMAILS or AUTH_ALLOWED_EMAIL_DOMAINS must be set in staging/prod; "
                "otherwise anyone who can sign up could read every case."
            )
        if "*" in config.CORS_ORIGINS:
            problems.append("CORS_ORIGINS must be an explicit list in staging/prod, not '*'.")
    if config.CPU_WORKER_COUNT < 0:
        problems.append("CPU_WORKER_COUNT cannot be negative.")
    if problems:
        raise RuntimeError(" ".join(problems))
    log_keys_in_use()


def log_keys_in_use() -> None:
    """Log the last characters of each API key, and warn when the OS value beat backend/.env."""
    has_dotenv = config.DOTENV_PATH.exists()
    for name in config.LOGGED_KEYS:
        value: str = getattr(config, name)
        tail = f"...{value[-config.KEY_TAIL_CHARS :]}" if value else "(not set)"
        if has_dotenv and name in config.ENV_SET_BEFORE_DOTENV:
            logger.warning(
                "%s is set in the OS/shell environment, so backend/.env's value is IGNORED. In use: %s", name, tail
            )
        else:
            logger.info("%s in use: %s", name, tail)
