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

    import time
    from app.ml.distance import StopRecord
    app.state.predictor.distance_service = SimpleNamespace(physical_stops=[
        StopRecord("1", "Majestic", "", 13, 77), StopRecord("2", "Silk Board", "", 13.1, 77)])
    fix = dict(latitude=13, longitude=77, accuracy=5, timestamp=time.time()*1000)
    route = dict(current_stop="Majestic", destination="Silk Board", leave="08:00")
    payload = dict(route, slot="1", location=fix)
    assert client.put(path, json=route).status_code == 422
    assert client.put(path, json=dict(payload, destination="Majestic")).status_code == 422
    assert client.put(path, json=dict(payload, destination="Unknown")).status_code == 422
    assert client.put(path, json=dict(payload, leave="24:30")).status_code == 422
    assert client.put(path, json=dict(payload, location=dict(fix, accuracy=51))).status_code == 422
    back = dict(current_stop="Silk Board", destination="Majestic", leave="17:00")
    assert client.put(path, json=dict(back, slot="2", location=fix)).status_code == 422
    users.update_one.assert_not_awaited()
    users.find_one_and_update.assert_not_awaited()
    users.find_one.return_value = {}
    users.find_one_and_update.return_value = {"favorite_commute": {"1": route}}
    assert client.put(path, json=payload).json()["routes"] == {"1": route}
    users.find_one.assert_not_awaited()
    assert users.find_one_and_update.call_args.args[1] == {"$set": {"favorite_commute.1": route}}
    users.find_one.return_value = {"favorite_commute": {"1": route}}
    assert client.get(path).json()["routes"] == {"1": route}
    second = dict(back, slot="2", location=dict(fix, latitude=13.1))
    both = {"1": route, "2": back}
    users.find_one_and_update.return_value = {"favorite_commute": both}
    assert client.put(path, json=second).json()["routes"] == both
    users.find_one.return_value = {"favorite_commute": both}
    users.find_one_and_update.return_value = {"favorite_commute": {"2": back}}
    assert client.delete(path+"?slot=1").json()["routes"] == {"2": back}
    assert users.find_one_and_update.call_args.args[1] == {"$unset": {"favorite_commute.1": ""}}
    users.find_one_and_update.return_value = None
    users.find_one.return_value = {"favorite_commute": COMMUTE}
    migrated = client.put(path, json=second).json()["routes"]
    assert migrated["1"]["board_from"] == "08:00"
    assert migrated["2"] == back
    morning = datetime(2026, 12, 10, 3, 0, tzinfo=timezone.utc)
    assert commute_match(both, "Majestic", "Silk Board", morning)
    assert not commute_match(both, "Majestic", "Silk Board", morning.replace(minute=1))


def test_one_way_commute_has_no_return_time_evidence():
    from app.services.commute import FavoriteCommute
    saved = FavoriteCommute.model_validate({k: v for k, v in COMMUTE.items() if k != "inbound"}).model_dump()
    morning = datetime(2026, 12, 10, 2, 30, tzinfo=timezone.utc)
    assert commute_match(saved, "Majestic", "Silk Board", morning) is True
    assert commute_match(saved, "Silk Board", "Majestic", morning) is None
