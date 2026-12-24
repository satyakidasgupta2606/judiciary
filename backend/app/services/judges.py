"""Master -> Judges."""

from __future__ import annotations

from typing import Any

from app import config
from app.core.errors import AppError
from app.domain.paths import build_slug
from app.infra.blob_store import BlobStore
from app.repositories.base import get_utc_now
from app.repositories.judges import JudgeRepository
from app.schemas.judges import JudgeCreate, JudgeRead, JudgeUpdate
from app.services.lawyers import check_photo

_PHOTO_KEYS = ("photo_path", "photo_content_type", "photo_updated_at")


def build_judge_key(name: str, court: str) -> str:
    """One judge per name per court: 'Surya Kant' in the Supreme Court -> surya-kant-supreme-court."""
    key = build_slug(f"{name} {court}")[: config.JUDGE_ID_MAX_CHARS].strip("-")
    if not build_slug(name):
        raise AppError(422, "invalid_judge_name", "The name needs at least one letter or digit.")
    return key


def to_record(body: JudgeCreate) -> dict[str, Any]:
    """Dates are stored as YYYY-MM-DD text."""
    return body.model_dump(mode="json")


def to_judge_read(record: dict[str, Any]) -> JudgeRead:
    fields = {key: value for key, value in record.items() if value is not None and key not in _PHOTO_KEYS}
    return JudgeRead.model_validate({**fields, "has_photo": bool(record.get("photo_path"))})


class JudgeService:
    def __init__(self, repo: JudgeRepository) -> None:
        self.repo = repo

    async def list_judges(self) -> list[JudgeRead]:
        return [to_judge_read(record) for record in await self.repo.list_all()]

    async def add_judge(self, body: JudgeCreate, added_by: str | None) -> JudgeRead:
        judge_id = build_judge_key(body.name, body.court)
        record = {**to_record(body), "created_at": get_utc_now(), "created_by": added_by}
        if not await self.repo.create(judge_id, record):
            raise AppError(409, "judge_exists", f"'{body.name}' of the {body.court} is already in the list.")
        return to_judge_read({**record, "id": judge_id})

    async def update_judge(self, judge_id: str, body: JudgeUpdate, updated_by: str | None) -> JudgeRead:
        if await self.repo.get(judge_id) is None:
            raise AppError(404, "judge_not_found", "Judge not found.")
        key = build_judge_key(body.name, body.court)
        for other in await self.repo.list_all():
            if (
                other["id"] != judge_id
                and build_judge_key(str(other.get("name", "")), str(other.get("court", ""))) == key
            ):
                raise AppError(409, "judge_exists", f"'{body.name}' of the {body.court} is already in the list.")
        await self.repo.save(judge_id, {**to_record(body), "updated_at": get_utc_now(), "updated_by": updated_by})
        saved = await self.repo.get(judge_id)
        assert saved is not None
        return to_judge_read(saved)

    async def delete_judge(self, judge_id: str, blobs: BlobStore | None = None) -> None:
        record = await self.repo.get(judge_id)
        if not await self.repo.delete(judge_id):
            raise AppError(404, "judge_not_found", "Judge not found.")
        if blobs is not None and record and record.get("photo_path"):
            await blobs.delete(str(record["photo_path"]))

    async def set_photo(
        self, blobs: BlobStore, judge_id: str, data: bytes, content_type: str, updated_by: str | None
    ) -> JudgeRead:
        """The judge's photo (optional): replaces any earlier one."""
        record = await self.repo.get(judge_id)
        if record is None:
            raise AppError(404, "judge_not_found", "Judge not found.")
        extension = check_photo(data, content_type)
        path = f"{config.JUDGE_PHOTO_FOLDER}/{judge_id}.{extension}"
        old = record.get("photo_path")
        await blobs.put(path, data, content_type)
        if old and old != path:
            await blobs.delete(str(old))
        await self.repo.save(
            judge_id,
            {
                "photo_path": path,
                "photo_content_type": content_type,
                "photo_updated_at": get_utc_now(),
                "updated_by": updated_by,
            },
        )
        saved = await self.repo.get(judge_id)
        assert saved is not None
        return to_judge_read(saved)

    async def delete_photo(self, blobs: BlobStore, judge_id: str) -> JudgeRead:
        record = await self.repo.get(judge_id)
        if record is None:
            raise AppError(404, "judge_not_found", "Judge not found.")
        if record.get("photo_path"):
            await blobs.delete(str(record["photo_path"]))
        await self.repo.save(judge_id, {"photo_path": None, "photo_content_type": None, "photo_updated_at": None})
        saved = await self.repo.get(judge_id)
        assert saved is not None
        return to_judge_read(saved)

    async def photo(self, blobs: BlobStore, judge_id: str) -> tuple[bytes, str]:
        record = await self.repo.get(judge_id)
        data = await blobs.get(str(record["photo_path"])) if record and record.get("photo_path") else None
        if record is None or data is None:
            raise AppError(404, "photo_not_found", "No photo for this judge.")
        return data, str(record.get("photo_content_type") or "image/jpeg")
