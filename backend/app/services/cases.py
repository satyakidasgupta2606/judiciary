"""Case Details: create, update, list/search."""

from __future__ import annotations

from typing import Any

from app import config
from app.core.errors import AppError
from app.domain.paths import build_case_id, build_case_prefix, build_documents_folder
from app.infra.blob_store import BlobStore
from app.repositories.base import decode_cursor, encode_cursor, get_utc_now
from app.repositories.cases import CaseRepository
from app.repositories.lawyers import LawyerRepository
from app.schemas.cases import CaseCreate, CaseLawyer, CaseRead, CaseUpdate, to_case_lawyers
from app.schemas.common import Page
from app.services.lawyers import LawyerService


def to_case_read(record: dict[str, Any]) -> CaseRead:
    return CaseRead.model_validate(
        {
            **{key: value for key, value in record.items() if value is not None},
            "id": record["id"],
        }
    )


def format_case_block(record: dict[str, Any] | None) -> str:
    """Case metadata injected into every assistant turn (same fields as before)."""
    if not record:
        return "No case has been selected for this conversation — case metadata is not available."

    def value_of(key: str) -> str:
        return str(record.get(key) or "[not provided]")

    return (
        f"Case Number: {value_of('case_number')}\n"
        f"Case Name: {value_of('case_name')}\n"
        f"Petitioners: {value_of('petitioners')}\n"
        f"Lawyers (Petitioners): {describe_lawyers(record.get('petitioner_lawyers'))}\n"
        f"Respondents: {value_of('respondents')}\n"
        f"Lawyers (Respondents): {describe_lawyers(record.get('respondent_lawyers'))}"
        + describe_party_details("Petitioner", record.get("petitioner_details"))
        + describe_party_details("Respondent", record.get("respondent_details"))
    )


PARTY_DETAIL_LABELS = (
    ("date_of_birth", "Date of Birth"),
    ("age", "Age"),
    ("parentage", "Parentage/Designation"),
    ("address", "Address"),
    ("police_station", "Police Station"),
    ("district", "District"),
    ("state", "State"),
    ("pin", "PIN Code"),
    ("email", "Email ID"),
)


def describe_party_details(side: str, value: Any) -> str:
    """Each party's details, numbered ('Petitioner No. 1: …'); blank fields are named as
    not given, so the Memo of Parties can flag them. Empty when none were entered."""
    parties = [item for item in value or [] if isinstance(item, dict) and item.get("name")]
    lines = []
    for number, party in enumerate(parties, start=1):
        details = "; ".join(
            f"{label}: {party.get(key)}" if party.get(key) not in (None, "") else f"{label}: [not given]"
            for key, label in PARTY_DETAIL_LABELS
        )
        lines.append(f"{side} No. {number}: {party['name']}; {details}")
    return ("\n" + "\n".join(lines)) if lines else ""


def describe_lawyers(value: Any) -> str:
    """'A; B (no longer appearing: C)': active lawyers, then any marked inactive."""
    lawyers = [CaseLawyer.model_validate(item) for item in to_case_lawyers(value)]
    active = "; ".join(lawyer.name for lawyer in lawyers if lawyer.is_active) or "[not provided]"
    inactive = "; ".join(lawyer.name for lawyer in lawyers if not lawyer.is_active)
    return f"{active} ({config.LAWYER_INACTIVE_NOTE}: {inactive})" if inactive else active


def _searchable_text(record: dict[str, Any], name: str) -> str:
    value = record.get(name, "")
    if name in ("petitioner_lawyers", "respondent_lawyers"):
        return " ".join(str(item.get("name", "")) for item in to_case_lawyers(value) if isinstance(item, dict))
    return str(value)


def _is_match(record: dict[str, Any], query: str) -> bool:
    return not query or any(query in _searchable_text(record, name).lower() for name in config.CASE_SEARCH_FIELDS)


class CaseService:
    def __init__(self, repo: CaseRepository, blob_store: BlobStore, lawyers: LawyerRepository) -> None:
        self.repo = repo
        self.blob_store = blob_store
        self.lawyers = lawyers

    async def _make_built_in_folders(self, prefix: str) -> None:
        for folder in config.BUILT_IN_FOLDERS:
            await self.blob_store.make_folder(build_documents_folder(prefix, folder))

    async def search_cases(self, query: str, limit: int, cursor: str | None) -> Page[CaseRead]:
        """Substring search across case fields (Firestore cannot do this natively;
        the case list is small, so it is filtered here and paged by id)."""
        needle = query.strip().lower()
        after_id = decode_cursor(cursor)
        records = sorted(
            (record for record in await self.repo.list_all() if _is_match(record, needle)),
            key=lambda record: (str(record["case_number"]).lower(), record["id"]),
        )
        if after_id is not None:
            ids = [record["id"] for record in records]
            records = records[ids.index(after_id) + 1 :] if after_id in ids else []
        page = records[:limit]
        next_cursor = encode_cursor(page[-1]["id"]) if len(records) > limit else None
        return Page[CaseRead](items=[to_case_read(record) for record in page], next_cursor=next_cursor)

    async def get_case(self, case_id: str) -> CaseRead:
        record = await self.repo.get(case_id)
        if record is None:
            raise AppError(404, "case_not_found", "Case not found.")
        return to_case_read(record)

    @staticmethod
    def _build_record(body: CaseUpdate) -> dict[str, Any]:
        return {**body.model_dump(), "updated_at": get_utc_now()}

    async def _check_lawyers(self, body: CaseUpdate, existing: dict[str, Any] | None) -> None:
        """Lawyers are picked from Master -> Advocates. Ones already on the case stay allowed
        (older cases list names that were never added there, or have since been removed)."""
        listed = {name.lower() for name in await LawyerService(self.lawyers).get_names()}
        for side in ("petitioner_lawyers", "respondent_lawyers"):
            kept = {str(item.get("name", "")).lower() for item in to_case_lawyers((existing or {}).get(side))}
            for lawyer in getattr(body, side):
                if lawyer.name.lower() not in listed | kept:
                    raise AppError(
                        422,
                        "lawyer_not_listed",
                        f"'{lawyer.name}' isn't in Master -> Advocates. An admin can add them there.",
                    )

    async def create_case(self, body: CaseCreate) -> CaseRead:
        case_id = build_case_id(body.case_number)
        if await self.repo.get(case_id) is not None:
            raise AppError(409, "case_exists", f"Case '{body.case_number}' already exists. Open it to edit it.")
        await self._check_lawyers(body, None)
        await self._make_built_in_folders(build_case_prefix(body.court, case_id))
        await self.repo.save(case_id, self._build_record(body))
        return await self.get_case(case_id)

    async def update_case(self, case_id: str, body: CaseUpdate) -> CaseRead:
        existing = await self.repo.get(case_id)
        if existing is None:
            raise AppError(404, "case_not_found", "Case not found.")
        await self._check_lawyers(body, existing)
        old_prefix = build_case_prefix(existing["court"], case_id)
        new_prefix = build_case_prefix(body.court, case_id)
        if new_prefix != old_prefix:
            # The court names the parent folder, so the case folder moves with it.
            try:
                await self.blob_store.move_folder(old_prefix, new_prefix)
            except FileExistsError as error:
                raise AppError(
                    409, "case_folder_exists", f"A folder for this case already exists under {new_prefix}."
                ) from error
        await self._make_built_in_folders(new_prefix)
        await self.repo.save(case_id, self._build_record(body))
        return await self.get_case(case_id)
