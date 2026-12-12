from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock

from bson import ObjectId
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.auth.auth import get_current_user
from app.auth.routes import router
from app.db.database import get_db
from app.services.commute import commute_match


COMMUTE = {
    "current_stop": "Majestic", "destination": "Silk Board",
    "outbound": {"board_from": "08:00", "board_until": "08:30", "arrive_from": "09:00", "arrive_until": "09:10"},
    "inbound": {"board_from": "23:45", "board_until": "00:20", "arrive_from": "01:00", "arrive_until": "01:15"},
}


def test_commute_match_uses_india_time_and_direction():
    morning = datetime(2026, 12, 10, 2, 30, tzinfo=timezone.utc)
    midnight = morning.replace(hour=18, minute=40)
    assert commute_match(COMMUTE, "majestic", "Silk Board", morning) is True
    assert commute_match(COMMUTE, "Silk Board", "Majestic", midnight) is True
    assert commute_match(COMMUTE, "Majestic", "Silk Board", midnight) is False
    assert commute_match(COMMUTE, "Majestic", "Hebbal", morning) is False
    assert commute_match(None, "Majestic", "Silk Board", morning) is None


def test_private_commute_endpoints():
    app = FastAPI()
    app.include_router(router)
    app.state.predictor = SimpleNamespace(stop_names=["Majestic", "Silk Board"])
    users = AsyncMock()
    users.update_one.return_value.matched_count = 1
    db = SimpleNamespace(users=users)
    app.dependency_overrides[get_db] = lambda: db
    client = TestClient(app)
    path = "/auth/me/commute"
    assert client.get(path).status_code == 401
    oid = ObjectId()
    app.dependency_overrides[get_current_user] = lambda: {"sub": str(oid)}

    assert client.put(path, json={**COMMUTE, "destination": "Majestic"}).status_code == 422
    assert client.put(path, json={**COMMUTE, "destination": "Unknown"}).status_code == 422
    invalid = {**COMMUTE["inbound"], "board_from": "24:30"}
    assert client.put(path, json={**COMMUTE, "inbound": invalid}).status_code == 422
    users.update_one.assert_not_awaited()

    assert client.put(path, json={**COMMUTE, "current_stop": "majestic"}).json()["commute"] == COMMUTE
    users.update_one.assert_awaited_once_with({"_id": oid}, {"$set": {"favorite_commute": COMMUTE}})
    users.find_one.return_value = {"favorite_commute": COMMUTE}
    assert client.get(path).json()["commute"] == COMMUTE
    users.find_one.assert_awaited_once_with({"_id": oid}, {"favorite_commute": 1})
    assert client.delete(path).json()["commute"] is None
    users.update_one.assert_awaited_with({"_id": oid}, {"$unset": {"favorite_commute": ""}})


def test_one_way_commute_has_no_return_time_evidence():
    from app.services.commute import FavoriteCommute
    saved = FavoriteCommute.model_validate({k: v for k, v in COMMUTE.items() if k != "inbound"}).model_dump()
    morning = datetime(2026, 12, 10, 2, 30, tzinfo=timezone.utc)
    assert commute_match(saved, "Majestic", "Silk Board", morning) is True
    assert commute_match(saved, "Silk Board", "Majestic", morning) is None
