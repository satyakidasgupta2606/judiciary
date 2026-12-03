from __future__ import annotations

import logging
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app import config
from app.core.startup import check_config
from app.main import create_app
from tests.conftest import build_services


async def test_health_with_request_id_echoes_it(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health", headers={"X-Request-ID": "abcdef123456"})
    assert response.status_code == 200
    assert response.headers["X-Request-ID"] == "abcdef123456"
    assert response.headers["X-Content-Type-Options"] == "nosniff"
    assert "default-src 'none'" in response.headers["Content-Security-Policy"]


async def test_request_id_with_invalid_format_is_replaced(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health", headers={"X-Request-ID": "bad id\nwith newline"})
    assert response.headers["X-Request-ID"] != "bad id\nwith newline"
    assert len(response.headers["X-Request-ID"]) == 32


async def test_unknown_route_returns_404_envelope(client: AsyncClient) -> None:
    response = await client.get("/api/v1/nope")
    assert response.status_code == 404
    body = response.json()
    assert body["code"] == "not_found" and body["request_id"]


async def test_me_without_or_with_bad_token_returns_401(client: AsyncClient) -> None:
    response = await client.get("/api/v1/me", headers={"Authorization": ""})
    assert response.status_code == 401 and response.json()["code"] == "unauthorized"
    response = await client.get("/api/v1/me", headers={"Authorization": "Bearer garbage"})
    assert response.status_code == 401 and response.json()["code"] == "invalid_token"


async def test_create_case_with_invalid_body_returns_422_envelope(client: AsyncClient) -> None:
    response = await client.post("/api/v1/cases", json={"case_number": ""})
    assert response.status_code == 422
    body = response.json()
    assert body["code"] == "validation_error" and isinstance(body["details"], list)
    assert {"loc", "message", "type"} <= set(body["details"][0])


async def test_me_with_email_outside_allowlist_returns_403(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "AUTH_ALLOWED_EMAIL_DOMAINS", ["court.in"])
    app = create_app(services=build_services())
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as test_client,
    ):
        allowed = await test_client.get("/api/v1/me", headers={"Authorization": "Bearer u1:judge@court.in"})
        blocked = await test_client.get("/api/v1/me", headers={"Authorization": "Bearer u2:someone@gmail.com"})
    assert allowed.status_code == 200
    assert blocked.status_code == 403 and blocked.json()["code"] == "not_allowed"


def test_check_config_in_prod_without_allowlist_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "ENVIRONMENT", "prod")
    with pytest.raises(RuntimeError, match="AUTH_ALLOWED"):
        check_config()
    monkeypatch.setattr(config, "AUTH_ALLOWED_EMAILS", ["a@b.in", "c@d.in"])
    check_config()


def test_check_config_without_required_setting_raises(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "GOOGLE_API_KEY", "")
    with pytest.raises(RuntimeError, match="GOOGLE_API_KEY"):
        check_config()


async def test_startup_without_required_setting_refuses_to_start(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "GOOGLE_API_KEY", "")
    app = create_app(services=build_services())
    with pytest.raises(RuntimeError, match="GOOGLE_API_KEY"):
        async with app.router.lifespan_context(app):
            pass


async def test_update_profile_with_name_sets_role_server_side(client: AsyncClient) -> None:
    response = await client.put("/api/v1/me/profile", json={"full_name": "Justice A"})
    assert response.status_code == 200
    assert response.json() == {
        "id": "u1",
        "email": "judge@court.in",
        "full_name": "Justice A",
        "role": "judge",
        "is_admin": True,  # locally, with no AUTH_ADMIN_EMAILS
    }


async def test_get_meta_returns_models_and_categories(client: AsyncClient) -> None:
    meta = (await client.get("/api/v1/meta")).json()
    assert meta["judgement_category"] == "judgement" and meta["default_model_id"] == "gemini-2.5-flash-lite"
    assert {model["id"] for model in meta["models"]} == {"gemini-2.5-flash-lite", "gpt-4.1", "qwen3-32b"}
    assert all("is_available" in model for model in meta["models"])


async def test_api_json_fields_are_snake_case(client: AsyncClient) -> None:
    """§0.2: every property in the published schema is snake_case."""
    schema = (await client.get("/api/openapi.json")).json()
    for name, component in schema["components"]["schemas"].items():
        for field in component.get("properties", {}):
            assert field == field.lower(), f"{name}.{field} is not snake_case"


def test_check_config_with_os_key_and_dotenv_warns_with_key_tail(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    dotenv = tmp_path / ".env"
    dotenv.write_text("GOOGLE_API_KEY=from-dotenv\n")
    monkeypatch.setattr(config, "DOTENV_PATH", dotenv)
    monkeypatch.setattr(config, "GOOGLE_API_KEY", "os-value-abc123")
    monkeypatch.setattr(config, "ENV_SET_BEFORE_DOTENV", frozenset({"GOOGLE_API_KEY"}))
    with caplog.at_level(logging.INFO, logger="app.core.startup"):
        check_config()
    google = [record for record in caplog.records if record.getMessage().startswith("GOOGLE_API_KEY")]
    assert google[0].levelno == logging.WARNING and "IGNORED" in google[0].getMessage()
    assert "...abc123" in google[0].getMessage() and "os-value" not in google[0].getMessage()
    groq = [record for record in caplog.records if record.getMessage().startswith("GROQ_API_KEY")]
    assert groq[0].levelno == logging.INFO and "(not set)" in groq[0].getMessage()
