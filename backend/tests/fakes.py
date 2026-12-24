"""In-memory stand-ins for Firestore, embeddings and chat models (no network)."""

from __future__ import annotations

import copy
import hashlib
import itertools
import re
from collections.abc import AsyncIterator
from typing import Any

import numpy as np
from google.api_core.exceptions import AlreadyExists
from google.cloud.firestore_v1.transforms import Increment
from langchain_core.language_models.fake_chat_models import GenericFakeChatModel
from langchain_core.messages import AIMessage

# ---------------------------------------------------------------- Firestore


class FakeSnapshot:
    def __init__(self, db: FakeFirestore, path: str) -> None:
        self.reference = FakeDocRef(db, path)
        self.id = path.rsplit("/", 1)[-1]
        self._data = copy.deepcopy(db.docs.get(path))

    @property
    def exists(self) -> bool:
        return self._data is not None

    def to_dict(self) -> dict[str, Any] | None:
        return copy.deepcopy(self._data)


def _apply(existing: dict[str, Any], data: dict[str, Any]) -> dict[str, Any]:
    out = dict(existing)
    for k, v in data.items():
        out[k] = (out.get(k) or 0) + v.value if isinstance(v, Increment) else copy.deepcopy(v)
    return out


class FakeDocRef:
    def __init__(self, db: FakeFirestore, path: str) -> None:
        self._db = db
        self.path = path
        self.id = path.rsplit("/", 1)[-1]

    async def get(self) -> FakeSnapshot:
        return FakeSnapshot(self._db, self.path)

    async def set(self, data: dict[str, Any], merge: bool = False) -> None:
        base = self._db.docs.get(self.path, {}) if merge else {}
        self._db.docs[self.path] = _apply(base, data)

    async def create(self, data: dict[str, Any]) -> None:
        if self.path in self._db.docs:
            raise AlreadyExists("exists")
        self._db.docs[self.path] = _apply({}, data)

    async def delete(self) -> None:
        self._db.docs.pop(self.path, None)

    def collection(self, name: str) -> FakeQuery:
        return FakeQuery(self._db, f"{self.path}/{name}")

    async def collections(self) -> AsyncIterator[FakeQuery]:
        for name in _child_names(self._db, self.path + "/", depth=1):
            yield self.collection(name)


class FakeQuery:
    DESCENDING = "DESCENDING"

    def __init__(
        self,
        db: FakeFirestore,
        path: str,
        filters: tuple = (),
        order: tuple | None = None,
        limit: int | None = None,
        after: dict[str, Any] | None = None,
    ) -> None:
        self._db, self._path, self._filters, self._order, self._limit, self._after = (
            db,
            path,
            filters,
            order,
            limit,
            after,
        )

    def _copy(self, **kw: Any) -> FakeQuery:
        args = {"filters": self._filters, "order": self._order, "limit": self._limit, "after": self._after, **kw}
        return FakeQuery(self._db, self._path, **args)

    def document(self, doc_id: str) -> FakeDocRef:
        return FakeDocRef(self._db, f"{self._path}/{doc_id}")

    @property
    def id(self) -> str:
        return self._path.rsplit("/", 1)[-1]

    @property
    def parent(self) -> FakeDocRef | None:
        return FakeDocRef(self._db, self._path.rsplit("/", 1)[0]) if "/" in self._path else None

    async def list_documents(self) -> AsyncIterator[FakeDocRef]:
        """Documents directly in this collection, including ones that only have subcollections."""
        for doc_id in _child_names(self._db, self._path + "/", depth=0):
            yield self.document(doc_id)

    def where(self, *, filter: Any) -> FakeQuery:
        return self._copy(filters=(*self._filters, (filter.field_path, filter.op_string, filter.value)))

    def order_by(self, field: str, direction: str = "ASCENDING") -> FakeQuery:
        return self._copy(order=(field, direction))

    def limit(self, n: int) -> FakeQuery:
        return self._copy(limit=n)

    def start_after(self, values: dict[str, Any]) -> FakeQuery:
        return self._copy(after=values)

    async def stream(self) -> AsyncIterator[FakeSnapshot]:
        prefix = self._path + "/"
        rows = [(p, d) for p, d in self._db.docs.items() if p.startswith(prefix) and "/" not in p[len(prefix) :]]
        for field, op, value in self._filters:
            assert op in ("==", "<")
            rows = [
                (p, d)
                for p, d in rows
                if (d.get(field) == value if op == "==" else d.get(field) is not None and d.get(field) < value)
            ]
        if self._order:
            field, direction = self._order
            rows.sort(key=lambda r: r[1].get(field) or "", reverse=direction == "DESCENDING")
            if self._after:
                pivot = self._after[field]
                rows = [
                    r
                    for r in rows
                    if (
                        (r[1].get(field) or "") < pivot
                        if direction == "DESCENDING"
                        else (r[1].get(field) or "") > pivot
                    )
                ]
        if self._limit is not None:
            rows = rows[: self._limit]
        for p, _ in rows:
            yield FakeSnapshot(self._db, p)


class FakeBatch:
    """All-or-nothing like Firestore's: a create on an existing document fails the whole batch."""

    def __init__(self) -> None:
        self._ops: list[tuple[str, FakeDocRef, dict[str, Any] | None, bool]] = []

    def delete(self, ref: FakeDocRef) -> None:
        self._ops.append(("delete", ref, None, False))

    def create(self, ref: FakeDocRef, data: dict[str, Any]) -> None:
        self._ops.append(("create", ref, data, False))

    def set(self, ref: FakeDocRef, data: dict[str, Any], merge: bool = False) -> None:
        self._ops.append(("set", ref, data, merge))

    async def commit(self) -> None:
        for kind, ref, _, _ in self._ops:
            if kind == "create" and ref.path in ref._db.docs:
                raise AlreadyExists("exists")
        for kind, ref, data, merge in self._ops:
            if kind == "delete":
                await ref.delete()
            elif kind == "create":
                await ref.create(data or {})
            else:
                await ref.set(data or {}, merge=merge)


def _child_names(db: FakeFirestore, prefix: str, depth: int) -> list[str]:
    """Names one level under `prefix` that have documents somewhere below (as Firestore lists them)."""
    names: set[str] = set()
    for path in db.docs:
        if path.startswith(prefix):
            parts = path[len(prefix) :].split("/")
            if len(parts) > depth:
                names.add(parts[0])
    return sorted(names)


class FakeFirestore:
    def __init__(self) -> None:
        self.docs: dict[str, dict[str, Any]] = {}

    async def collections(self) -> AsyncIterator[FakeQuery]:
        for name in _child_names(self, "", depth=1):
            yield self.collection(name)

    def collection(self, name: str) -> FakeQuery:
        return FakeQuery(self, name)

    def batch(self) -> FakeBatch:
        return FakeBatch()

    def close(self) -> None:
        pass


# ---------------------------------------------------------------- embeddings


class FakeEmbedder:
    """Bag-of-words hashing: texts sharing words have similar vectors."""

    def __init__(self, dim: int, model_name: str = "gemini-embedding-2") -> None:
        self.dim = dim
        self.model_name = model_name
        self.document_calls = 0
        self.embedded_texts = 0
        self.titles: list[str | None] = []

    def _vec(self, text: str) -> np.ndarray:
        v = np.zeros(self.dim, dtype="float32")
        for word in re.findall(r"[a-z]+", text.lower()):
            v[int(hashlib.md5(word.encode()).hexdigest(), 16) % self.dim] += 1.0
        return v

    async def embed_documents(self, texts: list[str], *, title: str | None = None) -> np.ndarray:
        self.document_calls += 1
        self.titles.append(title)
        self.embedded_texts += len(texts)
        return np.stack([self._vec(t) for t in texts])

    async def embed_query(self, text: str) -> np.ndarray:
        return self._vec(text)


class FakeEmbedderProvider:
    """The 'enabled Embed model': switch it with `use(...)`; None means no Embed model."""

    def __init__(self, embedder: FakeEmbedder | None) -> None:
        self.embedder = embedder

    def use(self, embedder: FakeEmbedder | None) -> None:
        self.embedder = embedder

    async def get(self) -> FakeEmbedder:
        if self.embedder is None:
            from app.core.errors import AppError

            raise AppError(503, "no_embed_model", "No Embed model is enabled.")
        return self.embedder

    async def get_model_name(self) -> str | None:
        return self.embedder.model_name if self.embedder else None


# ---------------------------------------------------------------- chat models


class FakeModelFactory:
    """Returns fake streaming chat models; records (model_id, max_tokens, temperature) and thinking levels."""

    def __init__(self, reply: str = "IN THE COURT OF ... ORDER 1. Background.") -> None:
        self.reply = reply
        self.calls: list[tuple[str, int, float]] = []
        self.thinking_levels: list[str | None] = []
        self.error: Exception | None = None  # set: every model call raises it (a provider failure)

    def __call__(
        self,
        spec: Any,
        *,
        max_tokens: int,
        temperature: float,
        thinking_level: str | None,
        timeout_seconds: float | None = None,
    ) -> Any:
        self.calls.append((spec.id, max_tokens, temperature))
        self.thinking_levels.append(thinking_level)
        if self.error is not None:
            from langchain_core.runnables import RunnableLambda

            error = self.error

            def fail(_: Any) -> Any:
                raise error

            return RunnableLambda(fail)
        return GenericFakeChatModel(messages=itertools.repeat(AIMessage(content=self.reply)))


class FakeReranker:
    """Reverses the search order and scores best-first; or fails, to test the fallback."""

    def __init__(self, label: str, *, should_fail: bool, is_per_search: bool = False, model_id: str = "") -> None:
        self.label = label
        self.model_id = model_id
        self.is_per_search = is_per_search
        self.should_fail = should_fail
        self.fail_reason: str | None = None
        self.calls: list[tuple[str, int, int]] = []  # (question, candidates, top_n)

    async def rerank(self, question: str, hits: list[Any], top_n: int) -> Any:
        from dataclasses import replace

        from app.llm.output import Usage
        from app.rag.rerank import RerankResult, keep_search_order

        self.calls.append((question, len(hits), top_n))
        if self.should_fail:
            return keep_search_order(hits, top_n, self.label, self.fail_reason)
        ranked = list(reversed(hits))[:top_n]
        scored = [
            replace(hit, score=round(1 - index / 100, 4), rerank_score=round(1 - index / 100, 4))
            for index, hit in enumerate(ranked)
        ]
        if self.is_per_search:
            return RerankResult(scored, search_count=1)
        return RerankResult(scored, usage=Usage(100, 10, False))


class FakeRerankerFactory:
    def __init__(self) -> None:
        self.should_fail = False
        self.fail_reason: str | None = None
        self.rerankers: list[FakeReranker] = []

    def __call__(self, spec: Any) -> FakeReranker:
        reranker = FakeReranker(
            spec.label, should_fail=self.should_fail, is_per_search=spec.billing == "per_search", model_id=spec.id
        )
        reranker.fail_reason = self.fail_reason
        self.rerankers.append(reranker)
        return reranker


class FakePaymentGateway:
    """Razorpay stand-in: orders get ids, and their status is set by the test."""

    def __init__(self) -> None:
        self.orders: dict[str, dict[str, Any]] = {}

    async def create_order(self, *, amount_paise: int, receipt: str, notes: dict[str, str]) -> dict[str, Any]:
        order = {
            "id": f"order_{len(self.orders) + 1:04d}",
            "amount": amount_paise,
            "receipt": receipt,
            "notes": notes,
            "status": "created",
        }
        self.orders[order["id"]] = order
        return order

    async def fetch_order(self, order_id: str) -> dict[str, Any]:
        return self.orders[order_id]

    async def aclose(self) -> None:
        pass


class FakeLiveSession:
    """Echoes each audio frame back as words: an interim, then a final when the stream ends."""

    def __init__(self, speech: FakeSpeech) -> None:
        self.speech = speech
        self.queue: Any = None
        self.frames = 0

    async def send_audio(self, pcm: bytes) -> None:
        from app.services.speech import LiveEvent

        self.frames += 1
        self.speech.audio_bytes += len(pcm)
        await self.queue.put(LiveEvent("interim", f"word{self.frames}"))

    async def end_audio(self) -> None:
        from app.services.speech import LiveEvent

        await self.queue.put(LiveEvent("final", " ".join(f"word{n}" for n in range(1, self.frames + 1))))

    async def events(self) -> Any:
        while True:
            yield await self.queue.get()


class FakeSpeech:
    """Gemini 3.5 Transcribe stand-in: records each call; the file transcript names its options."""

    def __init__(self) -> None:
        self.file_calls: list[dict[str, Any]] = []
        self.live_calls: list[dict[str, Any]] = []
        self.audio_bytes = 0
        self.voice_calls: list[dict[str, Any]] = []  # each open_voice: its instruction and texts spoken
        self.voice_error: Exception | None = None

    async def transcribe_file(
        self, spec: Any, audio: bytes, content_type: str, *, vocabulary: list[str], has_speakers: bool
    ) -> Any:
        from app.llm.output import Usage
        from app.services.speech import FileTranscript

        self.file_calls.append(
            {"model": spec.model, "vocabulary": vocabulary, "has_speakers": has_speakers, "size": len(audio)}
        )
        text = "Speaker 1: May it please the court.\n\nSpeaker 2: Proceed." if has_speakers else "Gemini words."
        return FileTranscript(text, Usage(1500, 40, False))

    def open_live(self, spec: Any, *, vocabulary: list[str]) -> Any:
        import asyncio
        import contextlib

        speech = self

        @contextlib.asynccontextmanager
        async def session() -> Any:
            speech.live_calls.append({"model": spec.model, "vocabulary": vocabulary})
            live = FakeLiveSession(speech)
            live.queue = asyncio.Queue()
            yield live

        return session()

    def open_voice(self, spec: Any, *, instruction: str, voice_name: str | None = None) -> Any:
        import contextlib

        from app.llm.output import Usage
        from app.services.speech import SpokenPiece

        speech = self
        call: dict[str, Any] = {"model": spec.model, "instruction": instruction, "voice": voice_name, "texts": []}

        class Voice:
            async def speak(self, text: str) -> Any:
                if speech.voice_error is not None:
                    raise speech.voice_error
                call["texts"].append(text)
                yield SpokenPiece(audio=b"\x01\x00" * 12_000)  # half a second at 24 kHz
                yield SpokenPiece(usage=Usage(len(text), 100, False, output_audio_tokens=100))

        @contextlib.asynccontextmanager
        async def session() -> Any:
            speech.voice_calls.append(call)
            yield Voice()

        return session()
