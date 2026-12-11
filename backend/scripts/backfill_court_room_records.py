"""Fill in Judges and Hearing date on Court Room records saved before they were recorded.

A hearing ended in the Court Room is saved in Court Proceedings as "Court Room arguments ...".
Records saved before Dec 8, 2026 show "Judges: —  Hearing date: —", because the text didn't
use the labels the court-proceedings reader looks for. This takes the bench and the date from
each ended hearing's roster entry and writes them onto its record. Only empty values are filled;
nothing else changes, and nothing is re-embedded or charged.

Usage (from backend/, with backend/.env set up as for the API):
    python -m scripts.backfill_court_room_records          # dry run: shows what it would fill
    python -m scripts.backfill_court_room_records --apply  # writes
"""

from __future__ import annotations

import argparse
import asyncio
from typing import Any

from app import config
from app.domain.hearing_dates import format_hearing_date
from app.domain.paths import build_document_id
from app.services.court_room import get_bench_names


async def backfill(db: Any, *, apply: bool) -> int:
    filled = 0
    async for hearing in db.collection(config.COLLECTION_ROSTER).stream():
        record = hearing.to_dict() or {}
        filename, case_id = record.get("record_filename"), record.get("case_id")
        if not (record.get("ended_at") and filename and case_id):
            continue
        reference = db.collection(config.COLLECTION_DOCUMENTS).document(
            build_document_id(str(case_id), config.COURT_PROCEEDINGS_CATEGORY, str(filename))
        )
        snapshot = await reference.get()
        if not snapshot.exists:
            print(f"- {filename}: no document record (deleted?), skipped")
            continue
        document = snapshot.to_dict() or {}
        updates: dict[str, Any] = {}
        if not document.get("judges"):
            updates["judges"] = get_bench_names(record)
        if not document.get("hearing_date"):
            updates["hearing_date"] = format_hearing_date(str(record.get("hearing_date", "")))
        if not updates:
            continue
        filled += 1
        shown = ", ".join(f"{key}: {value}" for key, value in updates.items())
        print(f"- {filename}: {'filled' if apply else 'would fill'} {shown}")
        if apply:
            await reference.set(updates, merge=True)  # only these fields change
    return filled


async def _main() -> None:
    from app.infra.firebase import firestore_client, init_firebase

    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apply", action="store_true", help="write the changes (default: dry run)")
    args = parser.parse_args()
    db = firestore_client(init_firebase())
    print(f"Firebase project: {db.project}{'' if args.apply else ' (dry run: nothing written)'}")
    count = await backfill(db, apply=args.apply)
    print(f"Done: {count} record(s) {'filled' if args.apply else 'to fill'}.")


if __name__ == "__main__":
    asyncio.run(_main())
