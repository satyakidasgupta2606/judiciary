"""The embedding model is the Embed model enabled in the model master; switching it."""

from __future__ import annotations

import json
from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.rag.embeddings import GeminiEmbedder
from tests.conftest import CASE_FOLDER, CASE_ID, EMBEDDING_DIMENSIONS, make_pdf, wait_job
from tests.fakes import FakeEmbedder
from tests.test_documents import upload
from tests.test_turns import build_turn, parse_events

BASE_PATH = f"/api/v1/cases/{CASE_ID}"
ACT_LINES = ["Representation of the People Act 1950 section 21 electoral rolls revision."]
EMBED_BODY = {
    "model_type": "embed",
    "is_reasoning_model": False,
    "pricing": [
        {
            "input_usd_per_million_tokens": 0.15,
            "input_token_limit": 2048,
            "output_usd_per_million_tokens": 0,
            "output_token_limit": 0,
            "effective_date": "2025-01-01",
        }
    ],
}


async def _statuses(client: AsyncClient, category: str) -> dict[str, str]:
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": category})).json()["items"]
    return {document["filename"]: document["embedding_status"] for document in documents}


async def test_switching_the_embed_model_marks_old_embeddings_outdated_until_embedded_again(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    services.embedders.use(FakeEmbedder(EMBEDDING_DIMENSIONS, "gemini-embedding-001"))
    for name in ("RP Act.pdf", "Evidence Act.pdf"):
        await wait_job(client, (await upload(client, "acts", name, ACT_LINES))["job"]["id"])
    assert await _statuses(client, "acts") == {"RP Act.pdf": "embedded", "Evidence Act.pdf": "embedded"}

    # An admin enables gemini-embedding-2 instead.
    services.embedders.use(FakeEmbedder(EMBEDDING_DIMENSIONS, "gemini-embedding-2"))
    assert await _statuses(client, "acts") == {"RP Act.pdf": "outdated", "Evidence Act.pdf": "outdated"}
    pending = (await client.get(f"{BASE_PATH}/document-embeddings")).json()
    assert pending["embedded_count"] == 0 and pending["pending_count"] == 2  # "Embed pending" redoes them

    # Search skips the folder still on the old model, and says why.
    response = await client.post(
        f"{BASE_PATH}/turns/stream", json=build_turn(categories=["acts"], question="electoral rolls section 21")
    )
    sources = next(event for event in parse_events(response.text) if event["type"] == "sources")
    assert sources["sources"] == []
    assert "embedded with gemini-embedding-001, not gemini-embedding-2" in sources["warnings"][0]

    # Embedding one again starts the folder's index afresh with the new model.
    job = await wait_job(client, (await client.post(f"{BASE_PATH}/documents/acts/RP Act.pdf/embedding")).json()["id"])
    assert job["status"] == "done"
    assert await _statuses(client, "acts") == {"RP Act.pdf": "embedded", "Evidence Act.pdf": "outdated"}
    index = await services.vector_store.load(f"supreme-court/{CASE_ID}", "acts")
    assert index.embedding_model == "gemini-embedding-2" and set(index.documents) == {"RP Act.pdf"}
    record = (await services.db.collection("documents").document(f"{CASE_ID}__acts__RP Act.pdf").get()).to_dict()
    assert record["embedding_model"] == "gemini-embedding-2"
    assert services.embedders.embedder.titles[-1] == "RP Act.pdf"  # the passage title sent with its chunks

    # "Embed pending" finishes the folder.
    started = await client.post(f"{BASE_PATH}/embedding-jobs", json={"mode": "pending"})
    assert (await wait_job(client, started.json()["id"]))["status"] == "done"
    assert await _statuses(client, "acts") == {"RP Act.pdf": "embedded", "Evidence Act.pdf": "embedded"}


async def test_records_from_before_the_model_was_stored_use_their_folder_index(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    """Your 45 documents: embedded with gemini-embedding-001, records without embedding_model."""
    folder = services.blob_store.root / CASE_FOLDER
    (folder / "documents" / "acts" / "Aadhaar Act.pdf").write_bytes(make_pdf(ACT_LINES))
    index_folder = folder / "faiss" / "acts"
    index_folder.mkdir(parents=True)
    services.embedders.use(FakeEmbedder(EMBEDDING_DIMENSIONS, "gemini-embedding-001"))
    await wait_job(client, (await client.post(f"{BASE_PATH}/documents/acts/Aadhaar Act.pdf/embedding")).json()["id"])
    # Make the record and the index look like the old app's: no model on the record,
    # and 'models/gemini-embedding-001' in the index metadata.
    doc_ref = services.db.collection("documents").document(f"{CASE_ID}__acts__Aadhaar Act.pdf")
    record = (await doc_ref.get()).to_dict()
    record.pop("embedding_model")
    await doc_ref.set(record)
    metadata_path = index_folder / "metadata.json"
    metadata = json.loads(metadata_path.read_text())
    metadata_path.write_text(json.dumps({**metadata, "embedding_model": "models/gemini-embedding-001"}))

    assert await _statuses(client, "acts") == {"Aadhaar Act.pdf": "embedded"}  # same model, old spelling
    services.embedders.use(FakeEmbedder(EMBEDDING_DIMENSIONS, "gemini-embedding-2"))
    assert await _statuses(client, "acts") == {"Aadhaar Act.pdf": "outdated"}


async def test_embedding_without_an_enabled_embed_model_fails_with_a_reason(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    services.embedders.use(None)
    job = await wait_job(client, (await upload(client, "acts", "RP Act.pdf", ACT_LINES))["job"]["id"])
    assert job["status"] == "error"
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "acts"})).json()["items"]
    assert documents[0]["embedding_status"] == "failed"
    assert "No Embed model is enabled" in documents[0]["embedding_error"]


async def test_only_one_embed_model_can_be_enabled(client: AsyncClient) -> None:
    await client.get("/api/v1/models")  # seeds Gemini Embedding 2, enabled
    body = {**EMBED_BODY, "provider_model_id": "google_genai:gemini-embedding-001", "label": "Gemini Embedding 1"}
    refused = await client.post("/api/v1/models", json=body)
    assert refused.status_code == 409 and refused.json()["code"] == "embed_model_enabled"
    assert "'Gemini Embedding 2' is the enabled Embed model" in refused.json()["message"]

    created = await client.post("/api/v1/models", json={**body, "is_enabled": False})
    assert created.status_code == 201
    # Switching: disable the current one, then enable the other.
    models = {model["id"]: model for model in (await client.get("/api/v1/models")).json()}
    current = models["gemini-embedding-2-embed"]
    current_body = {
        key: current[key] for key in ("label", "model_type", "is_reasoning_model", "provider_model_id", "pricing")
    }
    assert (
        await client.put("/api/v1/models/gemini-embedding-2-embed", json={**current_body, "is_enabled": False})
    ).status_code == 200
    model_id = created.json()["id"]
    assert (await client.put(f"/api/v1/models/{model_id}", json={**body, "is_enabled": True})).status_code == 200


async def test_embed_models_must_be_google_models(client: AsyncClient) -> None:
    body = {**EMBED_BODY, "provider_model_id": "openai:text-embedding-3-large", "label": "OpenAI", "is_enabled": False}
    refused = await client.post("/api/v1/models", json=body)
    assert refused.status_code == 422 and refused.json()["code"] == "embed_provider_not_supported"


class _RecordingClient:
    def __init__(self) -> None:
        self.documents: list[str] = []
        self.queries: list[str] = []

    async def aembed_documents(self, texts: list[str]) -> list[list[float]]:
        self.documents += texts
        return [[1.0, 0.0] for _ in texts]

    async def aembed_query(self, text: str) -> list[float]:
        self.queries.append(text)
        return [1.0, 0.0]


async def test_gemini_embedding_2_gets_googles_task_instructions_instead_of_task_type() -> None:
    embedder = GeminiEmbedder("gemini-embedding-2")
    client = _RecordingClient()
    embedder._clients[None] = client  # type: ignore[assignment]  # None: no task_type
    await embedder.embed_documents(["Section 21 provides ..."], title="REPRESENTATION OF THE PEOPLE ACT, 1950.pdf")
    await embedder.embed_documents(["no title"])
    await embedder.embed_query("Does SIR violate Article 14?")
    assert client.documents == [
        "title: REPRESENTATION OF THE PEOPLE ACT, 1950 | text: Section 21 provides ...",
        "title: none | text: no title",
    ]
    assert client.queries == ["task: question answering | query: Does SIR violate Article 14?"]


async def test_other_gemini_embedding_models_get_task_types_and_plain_text(monkeypatch: pytest.MonkeyPatch) -> None:
    embedder = GeminiEmbedder("models/gemini-embedding-001")
    assert embedder.model_name == "gemini-embedding-001"
    documents, queries = _RecordingClient(), _RecordingClient()
    embedder._clients["retrieval_document"] = documents  # type: ignore[assignment]
    embedder._clients["retrieval_query"] = queries  # type: ignore[assignment]
    await embedder.embed_documents(["Section 21"], title="Act.pdf")
    await embedder.embed_query("Article 14?")
    assert documents.documents == ["Section 21"] and queries.queries == ["Article 14?"]
    assert config.EMBED_INSTRUCTION_MODEL_PREFIXES == ("gemini-embedding-2",)


async def test_re_embedding_one_legacy_document_does_not_mark_the_others_embedded(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    """The re-embed icon on one row: it starts the folder's index afresh with the new model.
    The other documents' old records name no model; they must not borrow the new index's
    model and show "Embedded" when they are no longer in the index."""
    services.embedders.use(FakeEmbedder(EMBEDDING_DIMENSIONS, "gemini-embedding-001"))
    names = ("Day 26.pdf", "Day 27.pdf", "Day 28.pdf")
    for name in names:
        await wait_job(client, (await upload(client, "acts", name, ACT_LINES))["job"]["id"])
    for name in names:  # records from before the model was stored on them
        doc_ref = services.db.collection("documents").document(f"{CASE_ID}__acts__{name}")
        record = (await doc_ref.get()).to_dict()
        record.pop("embedding_model")
        await doc_ref.set(record)

    services.embedders.use(FakeEmbedder(EMBEDDING_DIMENSIONS, "gemini-embedding-2"))
    assert set((await _statuses(client, "acts")).values()) == {"outdated"}
    job = await wait_job(client, (await client.post(f"{BASE_PATH}/documents/acts/Day 26.pdf/embedding")).json()["id"])
    assert job["status"] == "done"
    assert services.embedders.embedder.titles == ["Day 26.pdf"]  # only the one document was embedded
    assert await _statuses(client, "acts") == {
        "Day 26.pdf": "embedded",
        "Day 27.pdf": "outdated",
        "Day 28.pdf": "outdated",
    }
    manage = (await client.get(f"{BASE_PATH}/document-embeddings")).json()
    assert (manage["embedded_count"], manage["pending_count"]) == (1, 2)
