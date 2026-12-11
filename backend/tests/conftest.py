from __future__ import annotations

import asyncio
import io
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any

import pytest
from httpx import ASGITransport, AsyncClient
from reportlab.lib.pagesizes import letter
from reportlab.pdfgen import canvas

from app import config
from app.core.rate_limit import RateLimiter
from app.infra.blob_store import LocalBlobStore
from app.infra.container import Services
from app.jobs.runner import JobRunner
from app.main import create_app
from app.rag.vector_store import VectorStore
from app.repositories.jobs import JobRepository
from tests.fakes import (
    FakeEmbedder,
    FakeEmbedderProvider,
    FakeFirestore,
    FakeModelFactory,
    FakePaymentGateway,
    FakeRerankerFactory,
    FakeSpeech,
)

EMBEDDING_DIMENSIONS = 64


# Constants every test runs with (React/FastAPI §6.1: tests change constants with monkeypatch).
TEST_CONFIG: dict[str, Any] = {
    "ENVIRONMENT": "test",
    "EMBEDDING_DIMENSIONS": EMBEDDING_DIMENSIONS,
    "CPU_WORKER_COUNT": 0,
    "GOOGLE_API_KEY": "test",
    "OPENAI_API_KEY": "test",
    "GROQ_API_KEY": "",
    "COHERE_API_KEY": "",
    "LLM_REQUESTS_PER_MINUTE": 1000,
    "CHUNK_SIZE_DEFAULT": 300,  # small test documents still make several chunks
    "CHUNK_OVERLAP_DEFAULT": 30,
    "AUTH_ALLOWED_EMAILS": [],
    "AUTH_ALLOWED_EMAIL_DOMAINS": [],
    "AUTH_ADMIN_EMAILS": [],
    "SHOULD_REQUIRE_VERIFIED_EMAIL": False,
    "CORS_ORIGINS": ["http://localhost:5173"],
    # Most tests are not about money: AI work is never refused unless a test raises the floor.
    "BALANCE_FLOOR_USD": -1e12,
    "RAZORPAY_KEY_ID": "rzp_test_key",
    "RAZORPAY_KEY_SECRET": "key-secret",
    "RAZORPAY_WEBHOOK_SECRET": "webhook-secret",
}


@pytest.fixture(autouse=True)
def test_config(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    """The same constants for every test, whatever backend/.env holds; case files in a temporary folder."""
    for name, value in TEST_CONFIG.items():
        monkeypatch.setattr(config, name, value)
    monkeypatch.setattr(config, "DOCUMENTS_ROOT", tmp_path / "case-files")
    monkeypatch.setattr(config, "FRONTEND_DIST_DIR", tmp_path / "no-frontend-build")


def verify_token(token: str) -> dict[str, Any]:
    # "<user id>:<email>" -> claims; anything else is invalid.
    user_id, _, email = token.partition(":")
    if not user_id or not email:
        raise ValueError("bad token")
    return {"uid": user_id, "email": email, "email_verified": True}


async def transcribe_fake(audio: bytes, filename: str, content_type: str) -> str:
    return "Hearing of 3 March\nJudges: A. Kumar\n\nDated: 3 March 2025\nThe hearing began."


def build_services() -> Services:
    db = FakeFirestore()
    config.DOCUMENTS_ROOT.mkdir(parents=True, exist_ok=True)
    blob_store = LocalBlobStore(config.DOCUMENTS_ROOT)
    embedders = FakeEmbedderProvider(FakeEmbedder(EMBEDDING_DIMENSIONS))
    return Services(
        db=db,  # type: ignore[arg-type]
        blob_store=blob_store,
        embedders=embedders,
        vector_store=VectorStore(blob_store, embedders, dimensions=EMBEDDING_DIMENSIONS),
        model_factory=FakeModelFactory(),
        reranker_factory=FakeRerankerFactory(),
        payment_gateway=FakePaymentGateway(),
        job_runner=JobRunner(JobRepository(db), max_runtime_seconds=30, stale_after_seconds=300),  # type: ignore[arg-type]
        verify_token=verify_token,
        transcriber=transcribe_fake,
        speech=FakeSpeech(),
        llm_rate_limiter=RateLimiter(config.LLM_REQUESTS_PER_MINUTE),
        cpu_executor=None,
    )


@pytest.fixture
def services() -> Services:
    return build_services()


@pytest.fixture
async def client(services: Services) -> AsyncIterator[AsyncClient]:
    app = create_app(services=services)
    async with app.router.lifespan_context(app):
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as test_client:
            test_client.headers["Authorization"] = "Bearer u1:judge@court.in"
            yield test_client


def make_pdf(lines: list[str]) -> bytes:
    buffer = io.BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=letter)
    y_position = 750
    for line in lines:
        pdf.drawString(50, y_position, line)
        y_position -= 16
        if y_position < 50:
            pdf.showPage()
            y_position = 750
    pdf.save()
    return buffer.getvalue()


CASE = {
    "case_number": "WP(C) 123/2024",
    "court": "Supreme Court",
    "case_name": "Association for Democratic Reforms v. Election Commission of India",
    "short_case_name": "SIR",
    "petitioners": "ADR",
    "petitioner_lawyers": [{"name": "Mr. A", "is_active": True}],
    "respondents": "ECI",
    "respondent_lawyers": [{"name": "Mr. B", "is_active": True}],
    "key_issues": ["Whether the revision is lawful"],
    "case_description": "Challenge to the special intensive revision of electoral rolls.",
}
CASE_ID = "wp-c-123-2024"
CASE_FOLDER = f"supreme-court/{CASE_ID}"  # under DOCUMENTS_ROOT


LAWYERS = ("Mr. A", "Mr. B")  # in Master -> Lawyers, so CASE can pick them


@pytest.fixture
async def case(client: AsyncClient) -> dict[str, Any]:
    for name in LAWYERS:
        await client.post("/api/v1/lawyers", json={"name": name})
    response = await client.post("/api/v1/cases", json=CASE)
    assert response.status_code == 201, response.text
    return dict(response.json())


async def wait_job(client: AsyncClient, job_id: str, max_wait: float = 10.0) -> dict[str, Any]:
    deadline = asyncio.get_running_loop().time() + max_wait
    while True:
        response = await client.get(f"/api/v1/jobs/{job_id}")
        assert response.status_code == 200, response.text
        job = dict(response.json())
        if job["status"] not in ("queued", "running"):
            return job
        if asyncio.get_running_loop().time() > deadline:
            raise AssertionError(f"job still {job['status']}")
        await asyncio.sleep(0.02)
