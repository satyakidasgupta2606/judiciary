"""Questions about the environment the API runs in, answered from `app.config`."""

from __future__ import annotations

from app import config


def is_local_environment() -> bool:
    """Local development and tests: API docs on, no HSTS, everyone an admin when no admins are listed."""
    return config.ENVIRONMENT in config.LOCAL_ENVIRONMENTS
