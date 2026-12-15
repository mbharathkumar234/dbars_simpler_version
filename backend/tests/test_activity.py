from datetime import datetime
from unittest.mock import AsyncMock
from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from app.api import activity
from app.auth.auth import create_access_token


def test_ist_days_distinct_users_and_ordering():
    before = datetime(2026, 12, 12, 18, 29)
    after = datetime(2026, 12, 12, 18, 31)
    rows = [{"role": "commuter", "user_id": uid, "created_at": at, "first_search": at}
            for uid, at in [("a", before), ("a", after), ("b", after)]]
    rows.append({"role": "admin", "user_id": "staff", "created_at": before})
    votes = [{"user_id": "a", "created_at": after.replace(minute=32)}] * 2
    votes.append({"user_id": "b", "created_at": after.replace(minute=30)})
    result = activity.summarize(["2026-12-12", "2026-12-13"], rows, votes)
    assert [r["active"] for r in result["daily"]] == [1, 2]
    assert result["active"] == result["voters"] == result["searchers"] == 2
    assert result["returning"] == result["converted"] == 1
    assert result["conversion"] == 50
    assert activity.summarize(["2026-12-12"], [], [])["conversion"] is None
    assert activity.summarize(["2026-12-12", "2026-12-13"], rows[:1], votes)["converted"] == 0


def test_activity_is_admin_only(monkeypatch):
    db = AsyncMock()
    db.users.find_one.return_value = {"is_active": 1, "token_version": 0, "role": "commuter"}
    async def fixture():
        yield db
    monkeypatch.setattr("app.db.database.get_db", fixture)
    app = FastAPI()
    app.include_router(activity.router)
    client = TestClient(app)
    assert client.get("/admin/activity").status_code == 401
    for role in ["commuter", "depot_manager"]:
        db.users.find_one.return_value["role"] = role
        token = create_access_token(str(ObjectId()), "test@example.org", role, "Test")
        assert client.get("/admin/activity", headers={"Authorization": "Bearer " + token}).status_code == 403
    db.users.find_one.return_value["role"] = "commuter"
    assert client.get("/admin/activity", headers={"Authorization": "Bearer " + token}).status_code == 401
    db.users.find_one.return_value = {"is_active": 1, "role": role, "token_version": 1}
    assert client.get("/admin/activity", headers={"Authorization": "Bearer " + token}).status_code == 401


@pytest.mark.asyncio
async def test_activity_does_not_count_visits_as_login(monkeypatch):
    db = AsyncMock()
    async def fixture():
        yield db
    monkeypatch.setattr(activity, "get_db", fixture)
    uid = str(ObjectId())
    for kind in ["google", "visit", "search"]:
        await activity.record(uid, "commuter", kind, datetime(2026, 12, 12))
    db.users.update_one.assert_awaited_once()
    db.usage_events.insert_one.assert_awaited_once()
    assert db.usage_events.insert_one.call_args.args[0]["method"] == "google"
    assert db.usage_events.update_one.await_count == 3
    assert "$min" in db.usage_events.update_one.call_args.args[1]
