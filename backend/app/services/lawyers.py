"""Master -> Advocates: names and contact details; the names fill a case's lawyer dropdowns."""

from __future__ import annotations

from typing import Any

from app import config
from app.core.errors import AppError
from app.domain.paths import build_slug
from app.infra.blob_store import BlobStore
from app.repositories.base import get_utc_now
from app.repositories.lawyers import LawyerRepository
from app.repositories.states import StateRepository
from app.schemas.lawyers import LawyerCreate, LawyerRead, LawyerUpdate
from app.services.states import StateService


def build_lawyer_id(name: str) -> str:
    lawyer_id = build_slug(name)[: config.LAWYER_ID_MAX_CHARS].strip("-")
    if not lawyer_id:
        raise AppError(422, "invalid_lawyer_name", "The name needs at least one letter or digit.")
    return lawyer_id


_PHOTO_KEYS = ("photo_path", "photo_content_type", "photo_updated_at")


def to_lawyer_read(record: dict[str, Any]) -> LawyerRead:
    fields = {key: value for key, value in record.items() if value is not None and key not in _PHOTO_KEYS}
    return LawyerRead.model_validate({**fields, "has_photo": bool(record.get("photo_path"))})


def check_photo(data: bytes, content_type: str) -> str:
    """The photo's file extension, if it is a JPEG, PNG or WebP image within the size limit."""
    if content_type not in config.ADVOCATE_PHOTO_TYPES:
        raise AppError(415, "photo_type", "The photo must be a JPEG, PNG or WebP image.")
    if not data:
        raise AppError(422, "photo_empty", "The photo is empty.")
    if len(data) > config.ADVOCATE_PHOTO_MAX_BYTES:
        limit = config.ADVOCATE_PHOTO_MAX_BYTES // (1024 * 1024)
        raise AppError(413, "photo_too_large", f"The photo must be at most {limit} MB.")
    looks_right = {
        "image/jpeg": data[:3] == b"\xff\xd8\xff",
        "image/png": data[:8] == b"\x89PNG\r\n\x1a\n",
        "image/webp": data[:4] == b"RIFF" and data[8:12] == b"WEBP",
    }[content_type]
    if not looks_right:
        raise AppError(415, "photo_type", "That file isn't the image it says it is.")
    return config.ADVOCATE_PHOTO_TYPES[content_type]


class LawyerService:
    def __init__(self, repo: LawyerRepository, states: StateRepository | None = None) -> None:
        self.repo = repo
        self.states = states

    async def _check_state(self, state: str) -> None:
        """A state, when given, comes from Master -> States."""
        if state and self.states is not None and state not in await StateService(self.states).get_names():
            raise AppError(422, "state_not_listed", f"'{state}' isn't in Master -> States.")

    async def list_lawyers(self) -> list[LawyerRead]:
        return [to_lawyer_read(record) for record in await self.repo.list_all()]

    async def get_names(self) -> set[str]:
        return {record["name"] for record in await self.repo.list_all()}

    async def add_lawyer(self, body: LawyerCreate, added_by: str | None) -> LawyerRead:
        await self._check_state(body.state)
        lawyer_id = build_lawyer_id(body.name)
        record = {**body.model_dump(), "created_at": get_utc_now(), "created_by": added_by}
        if not await self.repo.create(lawyer_id, record):
            raise AppError(409, "lawyer_exists", f"'{body.name}' is already in the list.")
        return to_lawyer_read({**record, "id": lawyer_id})

    async def update_lawyer(self, lawyer_id: str, body: LawyerUpdate, updated_by: str | None) -> LawyerRead:
        """Cases that already list this advocate keep the name they were saved with."""
        if await self.repo.get(lawyer_id) is None:
            raise AppError(404, "lawyer_not_found", "Advocate not found.")
        await self._check_state(body.state)
        name_key = build_lawyer_id(body.name)
        for other in await self.repo.list_all():
            if other["id"] != lawyer_id and build_lawyer_id(str(other.get("name", ""))) == name_key:
                raise AppError(409, "lawyer_exists", f"'{body.name}' is already in the list.")
        await self.repo.save(lawyer_id, {**body.model_dump(), "updated_at": get_utc_now(), "updated_by": updated_by})
        saved = await self.repo.get(lawyer_id)
        assert saved is not None
        return to_lawyer_read(saved)

    async def set_photo(
        self, blobs: BlobStore, lawyer_id: str, data: bytes, content_type: str, updated_by: str | None
    ) -> LawyerRead:
        """The advocate's photo, shown (gently animated, marked AI) while the AI advocate speaks
        for them in a hearing. Replaces any earlier one."""
        record = await self.repo.get(lawyer_id)
        if record is None:
            raise AppError(404, "lawyer_not_found", "Advocate not found.")
        extension = check_photo(data, content_type)
        path = f"{config.ADVOCATE_PHOTO_FOLDER}/{lawyer_id}.{extension}"
        old = record.get("photo_path")
        await blobs.put(path, data, content_type)
        if old and old != path:
            await blobs.delete(str(old))
        await self.repo.save(
            lawyer_id,
            {
                "photo_path": path,
                "photo_content_type": content_type,
                "photo_updated_at": get_utc_now(),
                "updated_by": updated_by,
            },
        )
        saved = await self.repo.get(lawyer_id)
        assert saved is not None
        return to_lawyer_read(saved)

    async def delete_photo(self, blobs: BlobStore, lawyer_id: str) -> LawyerRead:
        record = await self.repo.get(lawyer_id)
        if record is None:
            raise AppError(404, "lawyer_not_found", "Advocate not found.")
        if record.get("photo_path"):
            await blobs.delete(str(record["photo_path"]))
        await self.repo.save(lawyer_id, {"photo_path": None, "photo_content_type": None, "photo_updated_at": None})
        saved = await self.repo.get(lawyer_id)
        assert saved is not None
        return to_lawyer_read(saved)

    async def photo(self, blobs: BlobStore, lawyer_id: str) -> tuple[bytes, str]:
        record = await self.repo.get(lawyer_id)
        data = await blobs.get(str(record["photo_path"])) if record and record.get("photo_path") else None
        if record is None or data is None:
            raise AppError(404, "photo_not_found", "No photo for this advocate.")
        return data, str(record.get("photo_content_type") or "image/jpeg")

    async def delete_lawyer(self, lawyer_id: str) -> None:
        """Removes the name from the dropdowns only: cases that list it keep it."""
        if not await self.repo.delete(lawyer_id):
            raise AppError(404, "lawyer_not_found", "Advocate not found.")
