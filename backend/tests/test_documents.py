from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient

from app import config
from app.rag.text import extract_text
from tests.conftest import CASE, CASE_FOLDER, CASE_ID, make_pdf, wait_job

BASE_PATH = f"/api/v1/cases/{CASE_ID}"
CASE_UPDATE = {key: value for key, value in CASE.items() if key != "case_number"}
PROCEEDING_LINES = [
    "Revision of Electoral Rolls in Bihar - Day 1",
    "Judges: Surya Kant, Joymalya Bagchi",
    "Namrata Banerjee",
    "10 July 2025",
    "The Court heard arguments on the special intensive revision of electoral rolls.",
] + [f"Paragraph {number}: counsel argued about voters, documents and the electoral roll." for number in range(40)]


async def upload(
    client: AsyncClient, category: str, filename: str, lines: list[str], *, should_embed: bool = True
) -> dict[str, Any]:
    """Upload a PDF, then (as the app does in two clicks) clean it and embed it: the result has
    the upload's document and the embedding's job."""
    response = await client.post(
        f"{BASE_PATH}/documents",
        data={"category": category},
        files={"file": (filename, make_pdf(lines), "application/pdf")},
    )
    assert response.status_code == 201, response.text
    uploaded = dict(response.json())
    if should_embed:
        name = uploaded["document"]["filename"]
        await clean(client, category, name)
        embedding = await client.post(f"{BASE_PATH}/documents/{category}/{name}/embedding", json={})
        assert embedding.status_code == 202, embedding.text
        uploaded["job"] = embedding.json()
    return uploaded


async def clean_and_embed(client: AsyncClient, category: str, filename: str) -> dict[str, Any]:
    """The scanner icon, then Embed: the finished embedding job."""
    await clean(client, category, filename)
    response = await client.post(f"{BASE_PATH}/documents/{category}/{filename}/embedding", json={})
    assert response.status_code == 202, response.text
    return await wait_job(client, response.json()["id"])


async def clean(client: AsyncClient, category: str, filename: str, read_model_id: str | None = None) -> dict[str, Any]:
    """The scanner icon: check the PDF and clean it; the finished job."""
    body = {} if read_model_id is None else {"read_model_id": read_model_id}
    response = await client.post(f"{BASE_PATH}/documents/{category}/{filename}/cleaning", json=body)
    assert response.status_code == 202, response.text
    job = await wait_job(client, response.json()["id"])
    assert job["status"] == "done", job
    return job


async def test_upload_document_with_pdf_embeds_lists_downloads_and_deletes(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "court-proceedings", "../../Day 1.pdf", PROCEEDING_LINES)
    assert accepted["document"]["filename"] == "Day 1.pdf"  # path parts stripped server-side
    # Nothing ran on upload: not cleaned, not embedded (the helper then cleans and embeds it).
    assert (accepted["document"]["embedding_status"], accepted["document"]["cleaning_status"]) == (
        "pending",
        "not_done",
    )
    job = await wait_job(client, accepted["job"]["id"])
    assert job["status"] == "done" and job["result"]["chunk_count"] > 1

    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "court-proceedings"})).json()["items"]
    assert len(documents) == 1
    document = documents[0]
    assert document["embedding_status"] == "embedded" and document["chunk_count"] == job["result"]["chunk_count"]
    assert document["header"] == PROCEEDING_LINES[0]
    assert document["judges"] == []  # not read from the text ("Judges: Surya Kant, ..."): chosen in the app
    assert document["hearing_date"] == "10 July 2025"
    assert document["id"] == f"{CASE_ID}__court-proceedings__Day 1.pdf"

    response = await client.get(f"{BASE_PATH}/documents/court-proceedings/Day 1.pdf")
    assert response.status_code == 200 and response.content.startswith(b"%PDF-")
    assert "attachment" in response.headers["Content-Disposition"]

    response = await client.delete(f"{BASE_PATH}/documents/court-proceedings/Day 1.pdf")
    assert response.status_code == 204
    assert (await client.get(f"{BASE_PATH}/documents", params={"category": "court-proceedings"})).json()["items"] == []
    assert not (services.blob_store.root / CASE_FOLDER / "documents/court-proceedings/Day 1.pdf").exists()
    assert (await services.vector_store.load(CASE_FOLDER, "court-proceedings")).size == 0


async def test_download_document_when_missing_returns_404(client: AsyncClient, case: dict[str, Any]) -> None:
    response = await client.get(f"{BASE_PATH}/documents/orders/missing.pdf")
    assert response.status_code == 404 and response.json()["code"] == "document_not_found"


async def test_upload_document_with_bad_file_or_category_is_rejected(client: AsyncClient, case: dict[str, Any]) -> None:
    def post(filename: str, data: bytes, category: str = "orders") -> Any:
        return client.post(
            f"{BASE_PATH}/documents",
            data={"category": category},
            files={"file": (filename, data, "application/pdf")},
        )

    response = await post("x.pdf", b"hello")
    assert response.status_code == 415 and response.json()["code"] == "not_a_pdf"
    response = await post("x.exe", b"%PDF-1")
    assert response.status_code == 415 and response.json()["code"] == "unsupported_file_type"
    response = await post("x.pdf", b"%PDF-1", category="secret")
    assert response.status_code == 422 and response.json()["code"] == "unknown_category"


async def test_upload_document_over_size_limit_returns_413(
    client: AsyncClient, case: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(config, "UPLOAD_MAX_BYTES", 10)
    response = await client.post(
        f"{BASE_PATH}/documents",
        data={"category": "orders"},
        files={"file": ("x.pdf", b"%PDF-" + b"0" * 50, "application/pdf")},
    )
    assert response.status_code == 413 and response.json()["code"] == "payload_too_large"


async def test_uploading_the_same_name_again_replaces_it_and_must_be_cleaned_again(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    await upload(client, "orders", "o.pdf", ["An order of the court about electoral rolls."])
    again = await upload(client, "orders", "o.pdf", ["The corrected order."], should_embed=False)
    assert again["job"] is None
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "orders"})).json()["items"]
    assert [(item["filename"], item["cleaning_status"], item["embedding_status"]) for item in documents] == [
        ("o.pdf", "not_done", "pending")  # the old one's chunks are gone with it
    ]
    refused = await client.post(f"{BASE_PATH}/documents/orders/o.pdf/embedding", json={})
    assert refused.status_code == 409 and refused.json()["code"] == "not_cleaned"
    assert "scanner icon" in refused.json()["message"]


async def test_embedding_jobs_with_file_copied_by_hand_embed_it(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    # A file copied into a case folder by hand (no upload) is found and shows as pending.
    folder = services.blob_store.root / CASE_FOLDER / "documents" / "acts"
    (folder / "RP Act.pdf").write_bytes(make_pdf(["Representation of the People Act 1950 section 21."]))
    (folder / "notes.docx").write_bytes(b"ignored: not a PDF or transcript")
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "acts"})).json()["items"]
    assert [(document["filename"], document["embedding_status"]) for document in documents] == [
        ("RP Act.pdf", "pending")
    ]
    embeddings = (await client.get(f"{BASE_PATH}/document-embeddings")).json()
    assert (embeddings["pending_count"], embeddings["not_cleaned_count"]) == (0, 1)  # a PDF: clean it first
    response = await client.post(f"{BASE_PATH}/embedding-jobs", json={"mode": "pending"})
    assert (await wait_job(client, response.json()["id"]))["result"]["embedded_count"] == 0
    assert (await clean(client, "acts", "RP Act.pdf"))["result"]["cleaning_status"] == "not_required"
    embeddings = (await client.get(f"{BASE_PATH}/document-embeddings")).json()
    assert embeddings["pending_count"] == 1 and embeddings["items"][0]["filename"] == "RP Act.pdf"

    response = await client.post(f"{BASE_PATH}/embedding-jobs", json={"mode": "pending"})
    job = await wait_job(client, response.json()["id"])
    assert job["result"]["embedded_count"] == 1 and job["result"]["failures"] == []
    embeddings = (await client.get(f"{BASE_PATH}/document-embeddings")).json()
    assert embeddings["embedded_count"] == 1 and embeddings["pending_count"] == 0
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "acts"})).json()["items"]
    assert documents[0]["embedding_status"] == "embedded" and documents[0]["chunk_count"] >= 1

    response = await client.post(f"{BASE_PATH}/embedding-jobs", json={"mode": "all"})
    assert response.status_code == 422 and response.json()["code"] == "confirmation_required"
    response = await client.post(f"{BASE_PATH}/embedding-jobs", json={"mode": "all", "is_confirmed": True})
    job = await wait_job(client, response.json()["id"])
    assert job["status"] == "done" and job["result"]["embedded_count"] == 1


async def test_embed_one_document_with_file_copied_by_hand_embeds_only_it(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    folder = services.blob_store.root / CASE_FOLDER / "documents" / "acts"
    (folder / "RP Act.pdf").write_bytes(make_pdf(["Representation of the People Act 1950 section 21."]))
    (folder / "Evidence Act.pdf").write_bytes(make_pdf(["Indian Evidence Act 1872 section 3."]))
    await clean(client, "acts", "RP Act.pdf")

    response = await client.post(f"{BASE_PATH}/documents/acts/RP Act.pdf/embedding")
    assert response.status_code == 202, response.text
    job = await wait_job(client, response.json()["id"])
    assert job["status"] == "done" and job["result"]["chunk_count"] >= 1
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "acts"})).json()["items"]
    statuses = {document["filename"]: document["embedding_status"] for document in documents}
    assert statuses == {"RP Act.pdf": "embedded", "Evidence Act.pdf": "pending"}

    # Embedding it again replaces its chunks instead of adding a second copy.
    first_count = job["result"]["chunk_count"]
    job = await wait_job(client, (await client.post(f"{BASE_PATH}/documents/acts/RP Act.pdf/embedding")).json()["id"])
    index = await services.vector_store.load(f"supreme-court/{CASE_ID}", "acts")
    assert job["status"] == "done" and len(index.chunks) == first_count


async def test_embed_one_document_when_missing_or_already_embedding_is_refused(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    response = await client.post(f"{BASE_PATH}/documents/acts/Missing.pdf/embedding")
    assert response.status_code == 404 and response.json()["code"] == "document_not_found"

    folder = services.blob_store.root / CASE_FOLDER / "documents" / "acts"
    (folder / "RP Act.pdf").write_bytes(make_pdf(["Representation of the People Act 1950 section 21."]))
    await (
        services.db.collection("documents")
        .document(f"{CASE_ID}__acts__RP Act.pdf")
        .set({"case_id": CASE_ID, "category": "acts", "filename": "RP Act.pdf", "embedding_status": "embedding"})
    )
    response = await client.post(f"{BASE_PATH}/documents/acts/RP Act.pdf/embedding")
    assert response.status_code == 409 and response.json()["code"] == "already_embedding"


async def test_list_folders_returns_built_in_folders_then_created_ones(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    folders = (await client.get(f"{BASE_PATH}/folders")).json()
    assert [folder["name"] for folder in folders] == [
        "orders",
        "previous-judgements",
        "acts",
        "affidavit",
        "writ-petition",
        "court-proceedings",
        "constitution",
        "judgement",
    ]
    assert folders[1]["label"] == "Previous Judgements" and all(folder["is_built_in"] for folder in folders)
    # The built-in folders exist on disk as soon as the case is created.
    assert (services.blob_store.root / CASE_FOLDER / "documents" / "writ-petition").is_dir()

    response = await client.post(f"{BASE_PATH}/folders", json={"name": "Land Records"})
    assert response.status_code == 201
    assert response.json() == {"name": "land-records", "label": "Land Records", "is_built_in": False}
    assert (services.blob_store.root / CASE_FOLDER / "documents" / "land-records").is_dir()
    folders = (await client.get(f"{BASE_PATH}/folders")).json()
    assert folders[-1]["name"] == "land-records"  # after Judgement

    # The label keeps the name as typed; a folder made by hand gets one from its name.
    response = await client.post(f"{BASE_PATH}/folders", json={"name": "ECI"})
    assert response.json() == {"name": "eci", "label": "ECI", "is_built_in": False}
    (services.blob_store.root / CASE_FOLDER / "documents" / "tax-returns").mkdir()
    folders = (await client.get(f"{BASE_PATH}/folders")).json()
    assert [(folder["name"], folder["label"]) for folder in folders[-3:]] == [
        ("eci", "ECI"),
        ("land-records", "Land Records"),
        ("tax-returns", "Tax Returns"),
    ]

    response = await client.post(f"{BASE_PATH}/folders", json={"name": "land records"})
    assert response.status_code == 409 and response.json()["code"] == "folder_exists"
    response = await client.post(f"{BASE_PATH}/folders", json={"name": "../.."})
    assert response.status_code == 422 and response.json()["code"] == "invalid_folder_name"

    accepted = await upload(client, "land-records", "Khatian.pdf", ["Record of rights for plot 12."])
    await wait_job(client, accepted["job"]["id"])
    assert (services.blob_store.root / CASE_FOLDER / "documents" / "land-records" / "Khatian.pdf").is_file()
    response = await client.post(
        f"{BASE_PATH}/documents", data={"category": "missing"}, files={"file": ("a.pdf", b"%PDF-1")}
    )
    assert response.status_code == 422 and response.json()["code"] == "unknown_category"


async def test_update_case_with_new_court_moves_the_case_folder(
    client: AsyncClient, case: dict[str, Any], services: Any
) -> None:
    accepted = await upload(client, "orders", "Order 1.pdf", ["The order of the court is as follows."])
    await wait_job(client, accepted["job"]["id"])
    response = await client.put(BASE_PATH, json={**CASE_UPDATE, "court": "High Court"})
    assert response.status_code == 200
    root = services.blob_store.root
    assert not (root / CASE_FOLDER).exists()
    assert (root / "high-court" / CASE_ID / "documents" / "orders" / "Order 1.pdf").is_file()
    assert (root / "high-court" / CASE_ID / "faiss" / "orders" / "index.faiss").is_file()
    response = await client.get(f"{BASE_PATH}/documents/orders/Order 1.pdf")
    assert response.status_code == 200


async def test_transcripts_with_recorded_audio_are_saved_as_proceedings(
    client: AsyncClient, case: dict[str, Any]
) -> None:
    response = await client.post(
        f"{BASE_PATH}/transcriptions", files={"audio": ("rec.webm", b"\x1a\x45\xdf\xa3data", "audio/webm")}
    )
    assert response.status_code == 200, response.text
    text = response.json()["text"]
    response = await client.post(
        f"{BASE_PATH}/transcriptions", files={"audio": ("rec.exe", b"x", "application/x-msdownload")}
    )
    assert response.status_code == 415

    response = await client.post(f"{BASE_PATH}/transcripts", json={"label": "hearing 3", "text": text})
    assert response.status_code == 202
    await wait_job(client, response.json()["job"]["id"])
    documents = (await client.get(f"{BASE_PATH}/documents", params={"category": "court-proceedings"})).json()["items"]
    assert documents[0]["filename"] == "hearing 3.txt"
    assert documents[0]["judges"] == [] and documents[0]["hearing_date"] == "3 March 2025"
    # Transcripts are part of Embed / Manage, so 'Re-embed all' keeps them.
    items = (await client.get(f"{BASE_PATH}/document-embeddings")).json()["items"]
    assert any(item["filename"] == "hearing 3.txt" and item["status"] == "embedded" for item in items)


async def test_get_job_of_another_user_returns_404(client: AsyncClient, case: dict[str, Any]) -> None:
    accepted = await upload(client, "orders", "o.pdf", ["Order text about rolls."])
    response = await client.get(
        f"/api/v1/jobs/{accepted['job']['id']}", headers={"Authorization": "Bearer u2:other@court.in"}
    )
    assert response.status_code == 404


async def test_list_case_jobs_with_is_active_returns_only_running(client: AsyncClient, case: dict[str, Any]) -> None:
    accepted = await upload(client, "orders", "o.pdf", ["Order text about rolls."])
    await wait_job(client, accepted["job"]["id"])
    assert (await client.get(f"{BASE_PATH}/jobs", params={"is_active": True})).json() == []
    jobs = (await client.get(f"{BASE_PATH}/jobs")).json()
    assert sorted(job["type"] for job in jobs) == ["clean_document", "embed_document"]


async def test_documents_left_embedding_by_a_restart_are_marked_failed_at_startup(services: Any) -> None:
    from app.main import create_app

    documents = services.db.collection("documents")
    await documents.document("c__acts__a.pdf").set({"filename": "a.pdf", "embedding_status": "embedding"})
    await documents.document("c__acts__b.pdf").set({"filename": "b.pdf", "embedding_status": "queued"})
    await documents.document("c__acts__c.pdf").set({"filename": "c.pdf", "embedding_status": "embedded"})
    await documents.document("c__acts__d.pdf").set(
        {"filename": "d.pdf", "embedding_status": "pending", "cleaning_status": "cleaning"}
    )

    app = create_app(services=services)
    async with app.router.lifespan_context(app):
        pass

    statuses = {path.rsplit("__", 1)[-1]: data["embedding_status"] for path, data in services.db.docs.items()}
    assert statuses == {"a.pdf": "failed", "b.pdf": "failed", "c.pdf": "embedded", "d.pdf": "pending"}
    left = services.db.docs["documents/c__acts__d.pdf"]
    assert left["cleaning_status"] == "not_done" and "scanner icon again" in left["cleaning_error"]
    assert services.db.docs["documents/c__acts__a.pdf"]["embedding_error"].startswith("The server restarted")


async def test_the_server_starts_even_when_firestore_refuses_the_startup_reset(
    services: Any, monkeypatch: pytest.MonkeyPatch
) -> None:
    from google.api_core.exceptions import ResourceExhausted

    from app.main import create_app
    from app.repositories.documents import DocumentRepository

    async def quota_used_up(self: Any, message: str) -> int:
        raise ResourceExhausted("Quota exceeded.")

    monkeypatch.setattr(DocumentRepository, "fail_unfinished_embeddings", quota_used_up)
    app = create_app(services=services)
    async with app.router.lifespan_context(app):  # starts; the reset waits for the next start
        pass


async def test_documents_show_their_character_count(client: AsyncClient, case: dict[str, Any], services: Any) -> None:
    """Kept when embedded; counted once for documents embedded before it was kept."""
    lines = ["Representation of the People Act 1950.", "Section 21: revision of electoral rolls."]
    await wait_job(client, (await upload(client, "acts", "RP Act.pdf", lines))["job"]["id"])
    [listed] = (await client.get(f"/api/v1/cases/{CASE_ID}/documents", params={"category": "acts"})).json()["items"]
    expected = len(extract_text("RP Act.pdf", make_pdf(lines)).strip())
    assert listed["char_count"] == expected > 0

    doc_ref = services.db.collection("documents").document(f"{CASE_ID}__acts__RP Act.pdf")
    record = (await doc_ref.get()).to_dict()
    record.pop("char_count")
    await doc_ref.set(record)  # as embedded before the count was kept
    [listed] = (await client.get(f"/api/v1/cases/{CASE_ID}/documents", params={"category": "acts"})).json()["items"]
    assert listed["char_count"] == expected and listed["embedding_status"] == "embedded"
    assert (await doc_ref.get()).to_dict()["char_count"] == expected  # counted once, then kept
