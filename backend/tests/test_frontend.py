from __future__ import annotations

from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from app import config
from app.main import create_app
from tests.conftest import build_services


@pytest.fixture
async def site(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> AsyncClient:
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>app</title>")
    (dist / "favicon.svg").write_text("<svg/>")
    (dist / "assets" / "index-abc123.js").write_text("console.log(1)")
    (tmp_path / "secret.txt").write_text("outside the build")
    monkeypatch.setattr(config, "FRONTEND_DIST_DIR", dist)
    app = create_app(services=build_services())
    async with (
        app.router.lifespan_context(app),
        AsyncClient(transport=ASGITransport(app=app), base_url="http://t") as client,
    ):
        yield client


@pytest.mark.parametrize("path", ["/", "/cases/wp-c-640-2025/documents", "/master/charges"])
async def test_get_app_path_returns_index_with_frontend_headers(site: AsyncClient, path: str) -> None:
    response = await site.get(path)
    assert response.status_code == 200 and "<title>app</title>" in response.text
    assert response.headers["content-security-policy"] == config.FRONTEND_CSP
    assert response.headers["cache-control"] == config.INDEX_CACHE_CONTROL
    assert "microphone=(self)" in response.headers["permissions-policy"]


async def test_get_asset_returns_file_cached_for_a_year(site: AsyncClient) -> None:
    response = await site.get("/assets/index-abc123.js")
    assert response.status_code == 200 and response.text == "console.log(1)"
    assert response.headers["cache-control"] == config.ASSETS_CACHE_CONTROL
    assert (await site.get("/favicon.svg")).text == "<svg/>"


async def test_get_path_outside_build_returns_index_not_the_file(site: AsyncClient) -> None:
    response = await site.get("/..%2Fsecret.txt")
    assert "outside the build" not in response.text


async def test_get_unknown_api_path_returns_json_envelope_not_the_app(site: AsyncClient) -> None:
    response = await site.get("/api/v1/nope")
    assert response.status_code == 404 and response.json()["code"] == "not_found"
    health = await site.get("/api/v1/health")
    assert health.headers["content-security-policy"] == config.API_CSP


async def test_create_app_without_build_serves_api_only(client: AsyncClient) -> None:
    response = await client.get("/cases/anything")
    assert response.status_code == 404 and response.json()["code"] == "not_found"


async def test_head_app_path_returns_200(site: AsyncClient) -> None:
    assert (await site.head("/cases/x")).status_code == 200
