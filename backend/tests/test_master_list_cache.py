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


@pytest.mark.asyncio
async def test_a_hearing_and_its_case_are_read_once_for_many_requests() -> None:
    """The hearing page asks for the hearing (by its link) and its case on every request, and
    about once a second while someone dictates: they are kept briefly, and dropped on a change."""
    from app.repositories.cases import CaseRepository
    from app.repositories.list_cache import drop_cached_docs
    from app.repositories.roster import RosterRepository

    db = CountingFirestore()
    roster, cases = RosterRepository(db), CaseRepository(db)
    lookups: list[str] = []
    list_where = roster.list_where

    async def counted(field: str, value: str) -> list[dict[str, Any]]:
        lookups.append(value)
        return await list_where(field, value)

    roster.list_where = counted  # type: ignore[method-assign]
    hearing_id = await roster.add({"join_token": "T" * 22, "case_id": "c1"})
    await cases.save("c1", {"case_name": "A v. B"})
    for _ in range(5):
        assert (await roster.find_by_join_token("T" * 22) or {})["id"] == hearing_id
        assert (await cases.get("c1") or {})["case_name"] == "A v. B"
    assert len(lookups) == 1  # the link's lookup, once
    await roster.save(hearing_id, {"floor": {"name": "Mr. A"}})
    assert (await roster.find_by_join_token("T" * 22) or {})["floor"] == {"name": "Mr. A"}  # a change is seen
    assert len(lookups) == 2
    await cases.save("c1", {"case_name": "A v. C"})
    assert (await cases.get("c1") or {})["case_name"] == "A v. C"
    drop_cached_docs(db, "roster")
    drop_cached_docs(db, "cases")


@pytest.mark.asyncio
async def test_the_models_list_is_read_once_and_reread_after_a_change() -> None:
    from app.repositories.models import ModelRepository

    db = CountingFirestore()
    repo = ModelRepository(db)
    first = await repo.list_specs()  # seeds the defaults
    await repo.list_specs()
    await repo.get_single_enabled_spec("live_voice")
    assert db.streams == 1
    await repo.save_thinking(first[0].id, {"parameter": None, "levels": []})
    await repo.list_specs()
    assert db.streams == 2
    # Kept with no time limit: re-read only when a model is added (or edited, or deleted).
    assert float("inf") == config.MODEL_LIST_CACHE_SECONDS
    record = (await repo.list_with_records())[0][1]
    await repo.save("new-model", {**record, "label": "A new model"})
    assert "A new model" in [spec.label for spec in await repo.list_specs()]
    assert db.streams == 3
    await repo.delete("new-model")
    assert "A new model" not in [spec.label for spec in await repo.list_specs()]
    assert db.streams == 4
    drop_cached(db, config.COLLECTION_MODELS)
