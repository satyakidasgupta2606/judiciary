"""Gemini embeddings for the Embed model chosen in the model master.

gemini-embedding-2 takes the task as text in front of each input (it doesn't support
task_type): passages as "title: <file> | text: ...", questions as "task: question
answering | query: ...". Other Gemini embedding models get task_type retrieval_document
at indexing time and retrieval_query at search time.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
from collections.abc import Awaitable, Callable, Iterator
from functools import partial
from pathlib import PurePath
from typing import Any, Protocol, TypeVar

import numpy as np
from langchain_google_genai import GoogleGenerativeAIEmbeddings

from app import config
from app.core.errors import AppError
from app.llm.errors import describe_embedding_error, is_retryable_embedding_error

logger = logging.getLogger(__name__)


T = TypeVar("T")


@contextlib.contextmanager
def _reporting_embedding_errors() -> Iterator[None]:
    """After the retries: a 502 saying why embedding failed (e.g. a retired Embed model)."""
    try:
        yield
    except AppError:
        raise
    except Exception as error:
        raise AppError(502, "embedding_failed", describe_embedding_error(error)) from error


async def _with_retries(call: Callable[[], Awaitable[T]], what: str) -> T:
    """Retry while Google is busy or briefly failing, waiting longer each time."""
    wait = config.EMBED_RETRY_FIRST_WAIT_SECONDS
    for attempt in range(1, config.EMBED_RETRY_ATTEMPTS + 1):
        try:
            return await call()
        except Exception as error:
            if attempt == config.EMBED_RETRY_ATTEMPTS or not is_retryable_embedding_error(error):
                raise
            logger.warning(
                "Embedding busy; retrying",
                extra={
                    "fields": {"what": what, "attempt": attempt, "wait_seconds": wait, "error": type(error).__name__}
                },
            )
            await asyncio.sleep(wait)
            wait *= 2
    raise AssertionError("unreachable")


class Embedder(Protocol):
    model_name: str  # provider model name, e.g. gemini-embedding-2; stored with each index

    async def embed_documents(self, texts: list[str], *, title: str | None = None) -> np.ndarray: ...
    async def embed_query(self, text: str) -> np.ndarray: ...


class EmbedderProvider(Protocol):
    """Gives the embedder for the Embed model currently enabled in the model master."""

    async def get(self) -> Embedder: ...  # 503 no_embed_model if none is enabled
    async def get_model_name(self) -> str | None: ...  # None if none is enabled


def uses_task_instructions(model_name: str) -> bool:
    return model_name.startswith(config.EMBED_INSTRUCTION_MODEL_PREFIXES)


def build_title(filename: str | None) -> str:
    """The passage's title for gemini-embedding-2: its file name without the extension."""
    stem = PurePath(filename).stem.strip() if filename else ""
    return stem or config.EMBED_NO_TITLE


class GeminiEmbedder:
    def __init__(self, model_name: str) -> None:
        self.model_name = model_name.removeprefix("models/")
        self._clients: dict[str | None, GoogleGenerativeAIEmbeddings] = {}

    def _client(self, task_type: str | None) -> GoogleGenerativeAIEmbeddings:
        if task_type in self._clients:
            return self._clients[task_type]
        if not config.GOOGLE_API_KEY:
            raise AppError(503, "embeddings_not_configured", "GOOGLE_API_KEY is not configured on the server.")
        options: dict[str, Any] = {"model": f"models/{self.model_name}", "google_api_key": config.GOOGLE_API_KEY}
        if task_type is not None:
            options["task_type"] = task_type
        client = GoogleGenerativeAIEmbeddings(**options)
        self._clients[task_type] = client
        return client

    async def embed_documents(self, texts: list[str], *, title: str | None = None) -> np.ndarray:
        if not texts:
            return np.zeros((0, 0), dtype="float32")
        if uses_task_instructions(self.model_name):
            client = self._client(None)
            heading = build_title(title)
            texts = [config.EMBED_DOCUMENT_TEMPLATE.format(title=heading, text=text) for text in texts]
        else:
            client = self._client("retrieval_document")
        vectors: list[list[float]] = []
        # One request per batch, so a busy moment only repeats that batch.
        for start in range(0, len(texts), config.EMBED_BATCH_SIZE):
            batch = texts[start : start + config.EMBED_BATCH_SIZE]
            with _reporting_embedding_errors():
                vectors.extend(await _with_retries(partial(client.aembed_documents, batch), "document chunks"))
        return np.asarray(vectors, dtype="float32")

    async def embed_query(self, text: str) -> np.ndarray:
        if uses_task_instructions(self.model_name):
            client = self._client(None)
            text = config.EMBED_QUERY_TEMPLATE.format(text=text)
        else:
            client = self._client("retrieval_query")
        with _reporting_embedding_errors():
            vector: np.ndarray = np.asarray(
                await _with_retries(lambda: client.aembed_query(text), "search question"), dtype="float32"
            )
        return vector


class RegistryEmbedderProvider:
    """Reads the enabled Embed model from the model master on each use, so an admin's
    change applies without a restart. One embedder (and its clients) per model is kept."""

    def __init__(self, get_embed_model: Callable[[], Awaitable[tuple[str, str] | None]]) -> None:
        self._get_embed_model = get_embed_model  # -> (provider, model name) or None
        self._embedders: dict[str, GeminiEmbedder] = {}

    async def get_model_name(self) -> str | None:
        found = await self._get_embed_model()
        return found[1] if found else None

    async def get(self) -> Embedder:
        found = await self._get_embed_model()
        if found is None:
            raise AppError(
                503,
                "no_embed_model",
                "No Embed model is enabled. An admin can add one under Master -> Add Model (Model Type: Embed).",
            )
        provider, model_name = found
        if provider not in config.EMBED_PROVIDERS:
            raise AppError(
                503,
                "embed_provider_not_supported",
                f"Embedding with '{provider}' models isn't supported. Enable a Google (google_genai) Embed model.",
            )
        if model_name not in self._embedders:
            self._embedders[model_name] = GeminiEmbedder(model_name)
        return self._embedders[model_name]


def normalize(vectors: np.ndarray) -> np.ndarray:
    """L2-normalise rows so inner product == cosine similarity."""
    if vectors.ndim == 1:
        vectors = vectors.reshape(1, -1)
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    norms[norms == 0] = 1e-10
    result: np.ndarray = (vectors / norms).astype("float32")
    return result
