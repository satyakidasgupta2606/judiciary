"""FastAPI app factory: middleware, error envelope, routes, and process singletons."""

from __future__ import annotations

import logging
from collections.abc import AsyncIterator
from concurrent.futures import ProcessPoolExecutor
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from firebase_admin import auth as firebase_auth

from app import config
from app.api.v1.router import api_router
from app.core.environment import is_local_environment
from app.core.errors import register_exception_handlers
from app.core.frontend import mount_frontend
from app.core.logging import RequestIdMiddleware, configure_logging
from app.core.rate_limit import RateLimiter
from app.core.security_headers import SecurityHeadersMiddleware
from app.core.startup import check_config
from app.core.token_cache import VerifiedTokenCache
from app.infra.blob_store import LocalBlobStore
from app.infra.container import Services
from app.infra.firebase import firestore_client, init_firebase
from app.infra.razorpay import RazorpayGateway
from app.infra.shutdown import ending_streams_on_exit
from app.jobs.runner import JobRunner
from app.llm.models import ProviderModelFactory
from app.rag.embeddings import RegistryEmbedderProvider
from app.rag.rerank import build_reranker_factory
from app.rag.vector_store import VectorStore
from app.repositories.documents import DocumentRepository
from app.repositories.jobs import JobRepository
from app.repositories.models import ModelRepository
from app.services.hearing_events import hearing_hub
from app.services.speech import GeminiSpeech
from app.services.transcription import WhisperTranscriber

logger = logging.getLogger(__name__)


def build_services() -> Services:
    model_factory = ProviderModelFactory()
    app = init_firebase()
    db = firestore_client(app)
    config.DOCUMENTS_ROOT.mkdir(parents=True, exist_ok=True)
    blob_store = LocalBlobStore(config.DOCUMENTS_ROOT)
    logger.info("Case files folder", extra={"fields": {"documents_root": str(blob_store.root)}})
    models = ModelRepository(db)

    async def get_embed_model() -> tuple[str, str] | None:
        spec = await models.get_embed_spec()
        return (spec.provider, spec.model) if spec else None

    embedders = RegistryEmbedderProvider(get_embed_model)

    def verify_token(token: str) -> dict[str, object]:
        # A little clock skew is allowed: a PC clock a few seconds fast otherwise
        # rejects fresh tokens as "used too early".
        claims: dict[str, object] = firebase_auth.verify_id_token(
            token, app=app, clock_skew_seconds=config.TOKEN_CLOCK_SKEW_SECONDS
        )
        return claims

    return Services(
        db=db,
        blob_store=blob_store,
        embedders=embedders,
        vector_store=VectorStore(blob_store, embedders, dimensions=config.EMBEDDING_DIMENSIONS),
        model_factory=model_factory,
        reranker_factory=build_reranker_factory(model_factory),
        payment_gateway=RazorpayGateway(),
        job_runner=JobRunner(
            JobRepository(db),
            max_runtime_seconds=config.JOB_MAX_RUNTIME_SECONDS,
            stale_after_seconds=config.JOB_STALE_AFTER_SECONDS,
        ),
        verify_token=VerifiedTokenCache(
            verify_token,
            max_age_seconds=config.VERIFIED_TOKEN_CACHE_SECONDS,
            max_size=config.VERIFIED_TOKEN_CACHE_SIZE,
        ),
        transcriber=WhisperTranscriber(),
        speech=GeminiSpeech(),
        llm_rate_limiter=RateLimiter(config.LLM_REQUESTS_PER_MINUTE),
        cpu_executor=ProcessPoolExecutor(max_workers=config.CPU_WORKER_COUNT) if config.CPU_WORKER_COUNT else None,
    )


def create_app(services: Services | None = None) -> FastAPI:
    """`services` lets tests inject fakes; production builds real ones in the lifespan."""
    configure_logging(config.LOG_LEVEL)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        check_config()  # refuse to start without required settings
        owned = services is None
        app.state.services = services or build_services()
        try:
            reset_count = await DocumentRepository(app.state.services.db).fail_unfinished_embeddings(
                config.INTERRUPTED_EMBEDDING_MESSAGE
            )
        except Exception as error:  # e.g. Firestore's daily quota used up: start anyway
            reset_count = 0
            logger.warning(
                "Couldn't reset documents left embedding or cleaning; will try again at the next start",
                extra={"fields": {"error": f"{type(error).__name__}: {error}"}},
            )
        if reset_count:
            logger.warning("Reset documents left embedding", extra={"fields": {"count": reset_count}})
        logger.info("API started", extra={"fields": {"environment": config.ENVIRONMENT}})
        try:
            with ending_streams_on_exit(hearing_hub.close_all):
                yield
        finally:
            s: Services = app.state.services
            await s.job_runner.shutdown()
            await s.payment_gateway.aclose()
            if owned:
                if s.cpu_executor is not None:
                    s.cpu_executor.shutdown(wait=False, cancel_futures=True)
                s.db.close()  # type: ignore[no-untyped-call]

    app = FastAPI(
        title=config.APP_TITLE,
        version=config.APP_VERSION,
        lifespan=lifespan,
        docs_url=config.API_DOCS_URL if is_local_environment() else None,
        redoc_url=None,
        openapi_url=config.OPENAPI_URL if is_local_environment() else None,
    )
    # Order: the last added runs first. RequestId wraps everything else.
    app.add_middleware(SecurityHeadersMiddleware, hsts=not is_local_environment())
    app.add_middleware(
        CORSMiddleware,
        allow_origins=config.CORS_ORIGINS,
        allow_credentials=config.AUTH_USES_COOKIES,  # Bearer tokens, not cookies
        allow_methods=config.CORS_ALLOW_METHODS,
        allow_headers=config.CORS_ALLOW_HEADERS,
        expose_headers=config.CORS_EXPOSE_HEADERS,
    )
    app.add_middleware(RequestIdMiddleware)
    register_exception_handlers(app)
    app.include_router(api_router, prefix=config.API_PREFIX)
    mount_frontend(app)  # last: its catch-all route must not shadow the API
    return app
