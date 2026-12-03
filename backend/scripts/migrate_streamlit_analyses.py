"""Copy Analyze Judgement results saved by the Streamlit app into this app.

Streamlit kept one document per analysis, tied to the user and the judgement's file name
only (it had no case):
    judgement_analyses/{id}   {uid, judgement_doc_id, judgement_filename, model, text, created_at}

This app keeps them per case:
    analyses/{id}   {user_id, case_id, judgement_filename, model_label, text, created_at, ...}

The case is the one whose Judgement folder holds a PDF with that file name (upload it under
Documents -> Judgement first). If no case or several cases have it, the analysis is skipped
unless you name the case with --case.

Usage (from backend/, with backend/.env set up as for the API):
    python -m scripts.migrate_streamlit_analyses                    # dry run: shows what would be copied
    python -m scripts.migrate_streamlit_analyses --apply            # copies
    python -m scripts.migrate_streamlit_analyses --apply --case wp-c-640-2025
    python -m scripts.migrate_streamlit_analyses --apply --source-credentials old-project-key.json

Safe to run again: each analysis gets a fixed id, so ones already copied are skipped.
The Streamlit data is only read, never changed.
"""

from __future__ import annotations

import argparse
import asyncio
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from typing import Any

from google.api_core.exceptions import AlreadyExists

from app import config
from app.domain.paths import build_case_prefix, build_document_path
from scripts.migrate_streamlit_chats import to_utc_iso

SOURCE_COLLECTION = "judgement_analyses"  # the Streamlit app's FS_COLLECTION_JUDGEMENT_ANALYSES
MIGRATED_FROM = "streamlit"
# Fixed namespace, so the same Streamlit analysis always gets the same id here.
ANALYSIS_ID_NAMESPACE = uuid.UUID("8f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0")


@dataclass
class AnalysisReport:
    source_id: str
    filename: str
    model_label: str
    created_at: str
    case_id: str | None = None
    result: str = ""  # copied / already copied / would copy
    problem: str | None = None


@dataclass
class MigrationReport:
    analyses: list[AnalysisReport] = field(default_factory=list)

    @property
    def copied(self) -> int:
        return sum(analysis.result == "copied" for analysis in self.analyses)


def build_analysis_id(source_id: str) -> str:
    return uuid.uuid5(ANALYSIS_ID_NAMESPACE, f"streamlit:{source_id}").hex


async def find_cases_with_judgement(target_db: Any, blob_store: Any, filename: str) -> list[str]:
    """Ids of the cases whose Judgement folder holds `filename`."""
    found = []
    async for snapshot in target_db.collection(config.COLLECTION_CASES).stream():
        court = (snapshot.to_dict() or {}).get("court") or ""
        path = build_document_path(build_case_prefix(court, snapshot.id), config.JUDGEMENT_CATEGORY, filename)
        if await blob_store.get_generation(path) is not None:
            found.append(snapshot.id)
    return found


async def migrate(
    source_db: Any, target_db: Any, blob_store: Any, *, apply: bool, case_id: str | None = None
) -> MigrationReport:
    report = MigrationReport()
    if case_id is not None and not (await target_db.collection(config.COLLECTION_CASES).document(case_id).get()).exists:
        raise SystemExit(
            f"--case {case_id}: no such case in this app (use the id shown in its address, e.g. wp-c-640-2025)"
        )
    now = datetime.now(UTC)
    async for snapshot in source_db.collection(SOURCE_COLLECTION).stream():
        data = snapshot.to_dict() or {}
        filename = str(data.get("judgement_filename") or data.get("judgement_doc_id") or "")
        item = AnalysisReport(
            source_id=snapshot.id,
            filename=filename or "(no file name)",
            model_label=str(data.get("model") or "Unknown model"),
            created_at=to_utc_iso(data.get("created_at"), now),
        )
        report.analyses.append(item)
        uid, text = data.get("uid"), str(data.get("text") or "")
        if not uid or not filename or not text.strip():
            item.problem = "missing its user, file name or text"
            continue
        if case_id is not None:
            item.case_id = case_id
        else:
            cases = await find_cases_with_judgement(target_db, blob_store, filename)
            if len(cases) != 1:
                item.problem = (
                    f"no case has '{filename}' in its Judgement folder: upload it there, or pass --case"
                    if not cases
                    else f"'{filename}' is in several cases ({', '.join(cases)}): pass --case"
                )
                continue
            item.case_id = cases[0]
        if not apply:
            item.result = "would copy"
            continue
        try:
            await (
                target_db.collection(config.COLLECTION_ANALYSES)
                .document(build_analysis_id(snapshot.id))
                .create(
                    {
                        "user_id": uid,
                        "case_id": item.case_id,
                        "judgement_filename": filename,
                        "model_label": item.model_label,
                        "model_id": None,  # Streamlit saved only the model's label
                        "text": text,
                        "is_cut_off": False,
                        "warnings": [],
                        "created_at": item.created_at,
                        "migrated_from": MIGRATED_FROM,
                    }
                )
            )
            item.result = "copied"
        except AlreadyExists:
            item.result = "already copied"
    return report


def print_report(report: MigrationReport, *, apply: bool) -> None:
    print("Copying" if apply else "Dry run (nothing written; add --apply to copy)")
    for item in report.analyses:
        line = f"- {item.filename}  ({item.model_label}, {item.created_at})  [{item.source_id}]"
        if item.problem:
            line += f"  -> SKIPPED: {item.problem}"
        else:
            line += f"  -> {item.result} to case '{item.case_id}'"
        print(line)
    if apply:
        print(f"Done: {report.copied} analysis/analyses copied.")


async def _main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="copy (without it, only show what would be copied)")
    parser.add_argument("--case", help="put every analysis in this case (its id, e.g. wp-c-640-2025)")
    parser.add_argument(
        "--source-credentials",
        help="service-account key file of the Streamlit app's Firebase project, if it isn't this app's project",
    )
    args = parser.parse_args()

    import firebase_admin
    from firebase_admin import credentials, firestore_async

    from app.infra.blob_store import LocalBlobStore
    from app.infra.firebase import firestore_client, init_firebase

    target_db = firestore_client(init_firebase())
    source_db = target_db
    if args.source_credentials:
        source_app = firebase_admin.initialize_app(
            credentials.Certificate(args.source_credentials), name="streamlit-source"
        )
        source_db = firestore_async.client(source_app)
    report = await migrate(
        source_db, target_db, LocalBlobStore(config.DOCUMENTS_ROOT), apply=args.apply, case_id=args.case
    )
    print_report(report, apply=args.apply)


if __name__ == "__main__":
    asyncio.run(_main())
