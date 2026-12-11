"""Shows whose Ask AI questions are saved for which case, to explain a case that shows none.

Ask AI shows the questions saved under threads/{signed-in user's id}__{case id}. This lists every
such conversation with its number of questions, the account it belongs to (from Firebase Auth),
and every case with its id, so a mismatch in either is plain to see.

Usage (from backend/, with backend/.env set up as for the API):
    python -m scripts.list_saved_questions

Read only: nothing is changed. Prints account emails and case numbers, not questions or answers.
"""

from __future__ import annotations

import asyncio
from typing import Any

from app import config


def _email_for(user_id: str) -> str:
    from firebase_admin import auth

    try:
        return str(auth.get_user(user_id).email or "(no email)")
    except Exception:  # an id that isn't a Firebase Auth account (deleted, or another project)
        return "(no such account in this project)"


async def report(db: Any) -> None:
    print("Ask AI conversations (account, case id: questions saved):")
    async for thread in db.collection(config.COLLECTION_THREADS).stream():
        data = thread.to_dict() or {}
        user_id = str(data.get("user_id") or thread.id.split("__", 1)[0])
        case_id = str(data.get("case_id") or thread.id.split("__", 1)[-1])
        count = len([turn async for turn in thread.reference.collection(config.COLLECTION_THREAD_TURNS).stream()])
        print(f"- {_email_for(user_id)} [{user_id}], case '{case_id}': {count}")
    print("\nCases (id: case number):")
    async for case in db.collection(config.COLLECTION_CASES).stream():
        print(f"- {case.id}: {(case.to_dict() or {}).get('case_number', '')}")


async def _main() -> None:
    from app.infra.firebase import firestore_client, init_firebase

    db = firestore_client(init_firebase())
    print(f"Firebase project: {db.project}\n")
    await report(db)


if __name__ == "__main__":
    asyncio.run(_main())
