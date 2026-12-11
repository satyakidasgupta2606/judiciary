"""Copy Ask AI conversations saved by the Streamlit app into this app.

Streamlit kept one document per user and case:
    chat_history/{uid}__{case number}   {uid, case_number, turns: [{role, content, ts, model?}, ...]}
where `turns` alternates the judge's question ("user") and the answer ("assistant").

This app keeps one document per question-and-answer pair:
    threads/{uid}__{case id}/turns/{turn id}   {question, answer, model_label, created_at, ...}

Usage (from backend/, with backend/.env set up as for the API):
    python -m scripts.migrate_streamlit_chats                 # dry run: shows what would be copied
    python -m scripts.migrate_streamlit_chats --apply         # copies
    python -m scripts.migrate_streamlit_chats --apply --source-credentials old-project-key.json
        (only if the Streamlit app used a different Firebase project)
    python -m scripts.migrate_streamlit_chats --apply --from-export firestore-export/<project>-<time>
        (reads chat_history from a folder made by scripts.export_firestore, e.g. after
         the Streamlit collections were deleted from Firestore)

Safe to run again: each pair gets a fixed id, so pairs already copied are skipped.
The Streamlit data is only read, never changed. Each case must already exist in
this app (create it under Case first), with the same case number.
"""

from __future__ import annotations

import argparse
import asyncio
import contextlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from google.api_core.exceptions import AlreadyExists

from app import config
from app.core.errors import AppError
from app.domain.paths import build_case_id
from app.repositories.threads import build_thread_id

SOURCE_COLLECTION = "chat_history"  # the Streamlit app's FS_COLLECTION_CHAT_HISTORY
MIGRATED_FROM = "streamlit"
# Fixed namespace, so the same Streamlit pair always gets the same turn id.
TURN_ID_NAMESPACE = uuid.UUID("5d3c1f0e-8a7b-4c2d-9e6f-1a2b3c4d5e6f")


@dataclass
class ThreadReport:
    source_id: str
    case_number: str
    case_id: str | None = None
    pair_count: int = 0
    copied: int = 0
    already_copied: int = 0
    unanswered: int = 0
    problem: str | None = None


@dataclass
class Pair:
    index: int  # position of the question in the Streamlit list
    question: str
    answer: str
    model_label: str | None
    asked_at: str
    answered_at: str


@dataclass
class MigrationReport:
    threads: list[ThreadReport] = field(default_factory=list)

    @property
    def copied(self) -> int:
        return sum(thread.copied for thread in self.threads)


def to_utc_iso(value: Any, fallback: datetime) -> str:
    """Streamlit wrote datetime.utcnow().isoformat() (no zone, UTC); this app writes ...Z with milliseconds."""
    moment = fallback
    if isinstance(value, datetime):
        moment = value
    elif isinstance(value, str) and value.strip():
        try:
            moment = datetime.fromisoformat(value.strip().replace("Z", "+00:00"))
        except ValueError:
            moment = fallback
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def pair_turns(turns: list[dict[str, Any]], updated_at: Any) -> tuple[list[Pair], int]:
    """Each question with the answer right after it. Returns (pairs, unanswered questions).

    Entries without a timestamp get one just before the thread's last update, in order,
    so the conversation keeps its order."""
    base = datetime.now(UTC)
    if isinstance(updated_at, str):
        with contextlib.suppress(ValueError):
            base = datetime.fromisoformat(updated_at.replace("Z", "+00:00"))
    pairs: list[Pair] = []
    unanswered = 0
    index = 0
    while index < len(turns):
        turn = turns[index]
        if turn.get("role") != "user":
            index += 1  # an answer without its question
            continue
        following = turns[index + 1] if index + 1 < len(turns) else None
        if following is None or following.get("role") != "assistant":
            unanswered += 1
            index += 1
            continue
        fallback = base - timedelta(milliseconds=len(turns) - index)
        asked_at = to_utc_iso(turn.get("ts"), fallback)
        pairs.append(
            Pair(
                index=index,
                question=str(turn.get("content") or ""),
                answer=str(following.get("content") or ""),
                model_label=following.get("model") or None,
                asked_at=asked_at,
                answered_at=to_utc_iso(following.get("ts"), fallback + timedelta(microseconds=500)),
            )
        )
        index += 2
    return pairs, unanswered


class _ExportSnapshot:
    def __init__(self, document_id: str, data: dict[str, Any]) -> None:
        self.id = document_id
        self._data = data

    def to_dict(self) -> dict[str, Any]:
        return self._data


class _ExportCollection:
    def __init__(self, documents: list[dict[str, Any]]) -> None:
        self._documents = documents

    async def stream(self) -> Any:
        for document in self._documents:
            yield _ExportSnapshot(str(document["id"]), dict(document.get("data") or {}))


class ExportSource:
    """Reads collections from an export folder (data/<collection>.json, as scripts.export_firestore writes)."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.project = f"export {folder.name}"

    def collection(self, name: str) -> _ExportCollection:
        path = self.folder / "data" / f"{name}.json"
        return _ExportCollection(json.loads(path.read_text(encoding="utf-8")) if path.exists() else [])

    async def collections(self) -> Any:
        for path in sorted((self.folder / "data").glob("*.json")):
            yield _ExportSnapshot(path.stem, {})


def build_turn_id(source_id: str, pair: Pair) -> str:
    return uuid.uuid5(TURN_ID_NAMESPACE, f"{source_id}:{pair.index}:{pair.asked_at}").hex


async def migrate(source_db: Any, target_db: Any, *, apply: bool) -> MigrationReport:
    report = MigrationReport()
    async for snapshot in source_db.collection(SOURCE_COLLECTION).stream():
        data = snapshot.to_dict() or {}
        source_id = snapshot.id
        uid = str(data.get("uid") or source_id.split("__", 1)[0])
        case_number = str(data.get("case_number") or "")
        thread = ThreadReport(source_id=source_id, case_number=case_number or "(none)")
        report.threads.append(thread)

        turns = data.get("turns") or []
        pairs, thread.unanswered = pair_turns(turns, data.get("updated_at"))
        thread.pair_count = len(pairs)
        if not case_number:
            thread.problem = "no case number (Streamlit's 'general' thread): not copied"
            continue
        try:
            thread.case_id = build_case_id(case_number)
        except AppError:
            thread.problem = "the case number has no letters or digits"
            continue
        case = await target_db.collection(config.COLLECTION_CASES).document(thread.case_id).get()
        if not case.exists:
            thread.problem = f"case '{thread.case_id}' isn't in this app yet: create it under Case, then run again"
            continue
        if not apply or not pairs:
            continue

        thread_ref = target_db.collection(config.COLLECTION_THREADS).document(build_thread_id(uid, thread.case_id))
        existing = await thread_ref.get()
        await thread_ref.set(
            {
                "user_id": uid,
                "case_id": thread.case_id,
                "case_number": (case.to_dict() or {}).get("case_number", case_number),
                **({} if existing.exists else {"created_at": pairs[0].asked_at}),
                "updated_at": max(pairs[-1].answered_at, (existing.to_dict() or {}).get("updated_at") or ""),
            },
            merge=True,
        )
        turns_ref = thread_ref.collection(config.COLLECTION_THREAD_TURNS)
        for pair in pairs:
            try:
                await turns_ref.document(build_turn_id(source_id, pair)).create(
                    {
                        "user_id": uid,
                        "question": pair.question,
                        "answer": pair.answer,
                        "model_id": None,  # Streamlit saved only the model's label
                        "model_label": pair.model_label,
                        "created_at": pair.asked_at,
                        "answered_at": pair.answered_at,
                        "is_cut_off": False,
                        "sources": [],  # Streamlit didn't save which passages were cited
                        "migrated_from": MIGRATED_FROM,
                    }
                )
                thread.copied += 1
            except AlreadyExists:
                thread.already_copied += 1
    return report


def print_report(report: MigrationReport, *, apply: bool) -> None:
    print("Copying" if apply else "Dry run (nothing written; add --apply to copy)")
    for thread in report.threads:
        line = f"- {thread.case_number}  [{thread.source_id}]: {thread.pair_count} question(s) with answers"
        if thread.unanswered:
            line += f", {thread.unanswered} unanswered (skipped)"
        if thread.problem:
            line += f"  -> SKIPPED: {thread.problem}"
        elif apply:
            line += f"  -> copied {thread.copied}, already there {thread.already_copied}"
        else:
            line += f"  -> would copy to case '{thread.case_id}'"
        print(line)
    if apply:
        print(f"Done: {report.copied} question(s) copied.")


async def _main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="copy (without it, only show what would be copied)")
    parser.add_argument(
        "--source-credentials",
        help="service-account key file of the Streamlit app's Firebase project, if it isn't this app's project",
    )
    parser.add_argument(
        "--from-export", type=Path, help="an export folder (made by scripts.export_firestore) to read from"
    )
    args = parser.parse_args()

    import firebase_admin
    from firebase_admin import credentials, firestore_async

    from app.infra.firebase import firestore_client, init_firebase

    target_db = firestore_client(init_firebase())
    source_db: Any = target_db
    if args.from_export:
        if not (args.from_export / "data").is_dir():
            parser.error(f"{args.from_export} has no data folder: give the folder that holds data/ and schema.md")
        source_db = ExportSource(args.from_export)
    elif args.source_credentials:
        source_app = firebase_admin.initialize_app(
            credentials.Certificate(args.source_credentials), name="streamlit-source"
        )
        source_db = firestore_async.client(source_app)
    report = await migrate(source_db, target_db, apply=args.apply)
    print(f"Reading '{SOURCE_COLLECTION}' from: {source_db.project}")
    print_report(report, apply=args.apply)
    if not report.threads:
        names = sorted([collection.id async for collection in source_db.collections()])
        print(f"Found no Streamlit conversations: '{SOURCE_COLLECTION}' is empty or missing there.")
        print("Collections there: " + (", ".join(names) or "(none)"))
        print("If it was deleted from Firestore, read an earlier export with --from-export <folder>;")
        print("if the Streamlit app used another Firebase project, add --source-credentials <its key file>.")


if __name__ == "__main__":
    asyncio.run(_main())
