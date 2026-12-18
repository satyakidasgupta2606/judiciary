from __future__ import annotations

from typing import Any

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from google.api_core.exceptions import ResourceExhausted

from app import config
from app.core.errors import register_exception_handlers
from app.repositories.judges import JudgeRepository
from app.repositories.lawyers import LawyerRepository
from app.repositories.list_cache import drop_cached
from tests.fakes import FakeFirestore


class CountingFirestore(FakeFirestore):
    """Counts whole-collection reads."""

    def __init__(self) -> None:
        super().__init__()
        self.streams = 0

    def collection(self, name: str) -> Any:
        collection = super().collection(name)
        original = collection.stream
        outer = self

        def stream(*args: Any, **kwargs: Any) -> Any:
            outer.streams += 1
            return original(*args, **kwargs)

        collection.stream = stream
        return collection


@pytest.mark.asyncio
async def test_the_advocates_list_is_read_once_and_reread_after_a_change() -> None:
    db = CountingFirestore()
    repo = LawyerRepository(db)
    await repo.save("a", {"name": "A", "email": "a@bar.in"})
    assert [r["name"] for r in await repo.list_all()] == ["A"]
    await repo.list_all()
    assert db.streams == 1  # the second came from the copy
    await repo.save("b", {"name": "B"})
    assert [r["name"] for r in await repo.list_all()] == ["A", "B"]  # a change drops the copy
    assert db.streams == 2
    drop_cached(db, config.COLLECTION_LAWYERS)


@pytest.mark.asyncio
async def test_the_judges_copy_expires(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(config, "MASTER_LIST_CACHE_SECONDS", 0.0)
    db = CountingFirestore()
    repo = JudgeRepository(db)
    await repo.list_all()
    await repo.list_all()
    assert db.streams == 2


def test_a_used_up_database_quota_says_so() -> None:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/boom")
    async def boom() -> None:
        raise ResourceExhausted("Quota exceeded.")

    response = TestClient(app, raise_server_exceptions=False).get("/boom")
    assert response.status_code == 503
    assert response.json()["code"] == "database_quota"
    assert "free daily quota" in response.json()["message"]
