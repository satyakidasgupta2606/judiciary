"""One FAISS index per (case, category), stored on local disk under DOCUMENTS_ROOT.

Files under <court>/<case-id>/faiss/<category-slug>/:
    index.faiss      IndexFlatIP over L2-normalised vectors
    metadata.json    {version, embedding_model, dimensions, documents{filename: info}, chunks[...]}
                     (chunks[i] describes row i of the index; documents{} is the list of
                     embedded files and when each was embedded)

Writes for one (case, category) are serialised with an asyncio lock. That is
per process: run the API as a single process (one uvicorn worker on one VM) or move
indexes to a managed vector store before scaling out writes.
"""

from __future__ import annotations

import asyncio
import json
import logging
from collections import OrderedDict
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

import faiss
import numpy as np

from app import config
from app.domain.paths import build_index_folder
from app.infra.blob_store import BlobStore
from app.rag.embeddings import EmbedderProvider, normalize

logger = logging.getLogger(__name__)


@dataclass
class Chunk:
    document_id: str
    filename: str
    text: str


@dataclass
class DocumentEntry:
    document_id: str
    chunk_count: int
    embedded_at: str | None


@dataclass
class CategoryIndex:
    index: Any  # faiss.IndexFlatIP
    chunks: list[Chunk]
    documents: dict[str, DocumentEntry]
    embedding_model: str | None

    @property
    def size(self) -> int:
        return int(self.index.ntotal)


@dataclass
class Hit:
    category: str
    filename: str
    document_id: str
    text: str
    score: float


@dataclass
class SearchResult:
    hits: list[Hit]
    warnings: list[str] = field(default_factory=list)
    embedded_query: str | None = None  # the text embedded to search (None: nothing to search)


def _get_now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds").replace("+00:00", "Z")


def is_same_model(stored: str | None, current: str) -> bool:
    """Index metadata from before the Embed model came from the model master says
    'models/gemini-embedding-001'; compare without that prefix. None: an empty index."""
    return stored is None or stored.removeprefix("models/") == current.removeprefix("models/")


class VectorStore:
    def __init__(self, blob_store: BlobStore, embedders: EmbedderProvider, *, dimensions: int) -> None:
        self._blob_store = blob_store
        self._embedders = embedders  # the Embed model enabled in the model master
        self._dimensions = dimensions
        self._locks: dict[str, asyncio.Lock] = {}
        self._cache: OrderedDict[str, tuple[int | None, CategoryIndex]] = OrderedDict()

    # ---- loading / saving -------------------------------------------------

    @staticmethod
    def _build_paths(prefix: str, category: str) -> dict[str, str]:
        folder = build_index_folder(prefix, category)
        return {
            "index": folder + "index.faiss",
            "metadata": folder + "metadata.json",
        }

    def _build_empty(self, model_name: str | None = None) -> CategoryIndex:
        return CategoryIndex(faiss.IndexFlatIP(self._dimensions), [], {}, model_name)

    def get_lock(self, prefix: str, category: str) -> asyncio.Lock:
        return self._locks.setdefault(f"{prefix}|{category}", asyncio.Lock())

    async def load(self, prefix: str, category: str) -> CategoryIndex:
        paths = self._build_paths(prefix, category)
        key = paths["metadata"]
        generation = await self._blob_store.get_generation(paths["metadata"])
        if generation is None:
            return self._build_empty()
        cached = self._cache.get(key)
        if cached and cached[0] == generation:
            self._cache.move_to_end(key)
            return cached[1]

        loaded = await self._read_index(paths)
        self._cache[key] = (generation, loaded)
        self._cache.move_to_end(key)
        while len(self._cache) > config.VECTOR_INDEX_CACHE_MAX_COUNT:
            self._cache.popitem(last=False)
        return loaded

    async def _read_index(self, paths: dict[str, str]) -> CategoryIndex:
        raw_index = await self._blob_store.get(paths["index"])
        raw_metadata = await self._blob_store.get(paths["metadata"])
        if raw_index is None or raw_metadata is None:
            return self._build_empty()
        index = await asyncio.to_thread(faiss.deserialize_index, np.frombuffer(raw_index, dtype="uint8"))

        metadata = json.loads(raw_metadata)
        chunks = [Chunk(c["document_id"], c["filename"], c["text"]) for c in metadata.get("chunks", [])]
        documents = {
            filename: DocumentEntry(entry["document_id"], int(entry["chunk_count"]), entry.get("embedded_at"))
            for filename, entry in metadata.get("documents", {}).items()
        }
        return CategoryIndex(index, chunks, documents, metadata.get("embedding_model"))

    async def _save_index(self, prefix: str, category: str, data: CategoryIndex) -> None:
        paths = self._build_paths(prefix, category)
        serialized = await asyncio.to_thread(faiss.serialize_index, data.index)
        metadata = {
            "version": config.VECTOR_INDEX_METADATA_VERSION,
            "embedding_model": data.embedding_model,
            "dimensions": self._dimensions,
            "documents": {
                filename: {"document_id": e.document_id, "chunk_count": e.chunk_count, "embedded_at": e.embedded_at}
                for filename, e in data.documents.items()
            },
            "chunks": [{"document_id": c.document_id, "filename": c.filename, "text": c.text} for c in data.chunks],
        }
        # Index first, then metadata: a reader keys its cache on metadata's generation.
        await self._blob_store.put(paths["index"], serialized.tobytes(), "application/octet-stream")
        await self._blob_store.put(paths["metadata"], json.dumps(metadata).encode("utf-8"), "application/json")

    # ---- mutations (callers hold self.get_lock(prefix, category)) ------------

    def _remove_filename(self, data: CategoryIndex, filename: str) -> CategoryIndex:
        kept_rows = [row for row, chunk in enumerate(data.chunks) if chunk.filename != filename]
        new_index = faiss.IndexFlatIP(self._dimensions)
        if kept_rows and data.size:
            # Reuse stored vectors: deleting a document never re-embeds the rest.
            vectors = data.index.reconstruct_n(0, data.size)[kept_rows]
            new_index.add(vectors)
        documents = {name: entry for name, entry in data.documents.items() if name != filename}
        chunks = [data.chunks[row] for row in kept_rows]
        return CategoryIndex(new_index, chunks, documents, data.embedding_model)

    async def upsert_document(
        self, prefix: str, category: str, *, document_id: str, filename: str, chunks: list[str]
    ) -> int:
        """Idempotent: replaces any chunks already embedded for `filename`.

        If the folder's index was built with another embedding model, it is started afresh:
        vectors from two models can't be searched together. Its other documents then show
        "Embed again" (their records name the old model)."""
        embedder = await self._embedders.get()
        current = await self.load(prefix, category)
        if current.size and not is_same_model(current.embedding_model, embedder.model_name):
            logger.info(
                "Starting a new index for the new embedding model",
                extra={"fields": {"category": category, "old": current.embedding_model, "new": embedder.model_name}},
            )
            current = self._build_empty(embedder.model_name)
        vectors = normalize(await embedder.embed_documents(chunks, title=filename)) if chunks else None
        updated = self._remove_filename(current, filename)
        if vectors is not None and len(vectors):
            updated.index.add(vectors)
            updated.chunks.extend(Chunk(document_id, filename, text) for text in chunks)
        # Recorded even with 0 chunks (e.g. a scanned PDF with no text layer), so
        # the document shows as processed instead of 'pending' forever.
        updated.documents[filename] = DocumentEntry(document_id, len(chunks), _get_now_iso())
        updated.embedding_model = embedder.model_name
        await self._save_index(prefix, category, updated)
        return len(chunks)

    async def delete_document(self, prefix: str, category: str, filename: str) -> int:
        current = await self.load(prefix, category)
        if filename not in current.documents and not any(c.filename == filename for c in current.chunks):
            return 0
        updated = self._remove_filename(current, filename)
        await self._save_index(prefix, category, updated)
        return current.size - updated.size

    async def clear_index(self, prefix: str, category: str) -> None:
        await self._save_index(prefix, category, self._build_empty())

    # ---- search ---------------------------------------------------------------

    async def search(
        self, prefix: str, categories: list[str], query: str, *, top_k_per_category: int, top_k_overall: int
    ) -> SearchResult:
        """Embed the query once, search each category's index (wide net), then
        keep the best `top_k_overall` hits across all of them."""
        result = SearchResult(hits=[])
        loaded = [(category, await self.load(prefix, category)) for category in categories]
        loaded = [(category, data) for category, data in loaded if data.size]
        if not loaded:
            return result
        embedder = await self._embedders.get()
        indexes: list[tuple[str, CategoryIndex]] = []
        for category, data in loaded:
            if not is_same_model(data.embedding_model, embedder.model_name):
                result.warnings.append(
                    f"'{category}' was embedded with {data.embedding_model}, not {embedder.model_name}: "
                    "it isn't searched until its documents are embedded again."
                )
                continue
            indexes.append((category, data))
        if not indexes:
            return result

        query_vector = normalize(await embedder.embed_query(query))
        result.embedded_query = query
        for category, data in indexes:
            scores, rows = data.index.search(query_vector, min(top_k_per_category, data.size))
            for score, row in zip(scores[0], rows[0], strict=True):
                if row < 0:
                    continue
                chunk = data.chunks[int(row)]
                result.hits.append(Hit(category, chunk.filename, chunk.document_id, chunk.text, float(score)))
        result.hits.sort(key=lambda hit: hit.score, reverse=True)
        result.hits = result.hits[:top_k_overall]
        return result
