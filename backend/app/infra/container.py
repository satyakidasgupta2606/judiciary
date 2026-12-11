"""Process-wide singletons, created once in the lifespan and read by dependencies."""

from __future__ import annotations

import asyncio
from collections.abc import Callable
from concurrent.futures import Executor
from dataclasses import dataclass
from functools import partial
from typing import Any, Protocol, TypeVar

from google.cloud.firestore import AsyncClient

from app.core.rate_limit import RateLimiter
from app.infra.blob_store import BlobStore
from app.infra.razorpay import PaymentGateway
from app.jobs.runner import JobRunner
from app.llm.models import ModelFactory
from app.rag.embeddings import EmbedderProvider
from app.rag.rerank import RerankerFactory
from app.rag.vector_store import VectorStore
from app.services.speech import SpeechProvider

T = TypeVar("T")


class TokenVerifier(Protocol):
    def __call__(self, token: str) -> dict[str, Any]: ...


class Transcriber(Protocol):
    async def __call__(self, audio: bytes, filename: str, content_type: str) -> str: ...


@dataclass
class Services:
    db: AsyncClient
    blob_store: BlobStore
    embedders: EmbedderProvider  # the Embed model enabled in the model master
    vector_store: VectorStore
    model_factory: ModelFactory
    reranker_factory: RerankerFactory
    payment_gateway: PaymentGateway
    job_runner: JobRunner
    verify_token: TokenVerifier
    transcriber: Transcriber  # OpenAI Whisper: when no Transcribe model is enabled in the master
    speech: SpeechProvider  # Gemini 3.5 Transcribe (file and live)
    llm_rate_limiter: RateLimiter
    cpu_executor: Executor | None = None

    async def run_cpu_bound(self, function: Callable[..., T], *args: Any) -> T:
        """CPU-bound work (PDF parsing) off the event loop: process pool when
        configured, else a thread."""
        if self.cpu_executor is None:
            return await asyncio.to_thread(function, *args)
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self.cpu_executor, partial(function, *args))
