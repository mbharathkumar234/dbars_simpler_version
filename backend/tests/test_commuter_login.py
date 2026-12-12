from unittest.mock import AsyncMock, patch
import pytest
from fastapi import HTTPException
from bson import ObjectId
from app.auth import commuter as c
from app.auth.auth import decode_token, hash_password
from app.auth import routes
from pydantic import ValidationError

pytestmark = pytest.mark.asyncio


@pytest.mark.parametrize("role,active", [("admin", 1), ("depot_manager", 1), ("commuter", 0)])
async def test_staff_and_inactive_accounts_blocked(role, active):
    db = AsyncMock()
    db.users.find_one_and_update.return_value = {"role": role, "is_active": active}
    with pytest.raises(HTTPException) as err:
        await c.sign_in(db, "test@gmail.com")
    assert err.value.status_code == 403


async def test_code_consumed_once(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "fixture")
    monkeypatch.setenv("BREVO_SENDER_EMAIL", "test@example.org")
    db = AsyncMock()
    db.commuter_codes.find_one_and_delete.side_effect = [{"tries": 0}, None]
    db.users.find_one.return_value = None
    db.users.insert_one.return_value.inserted_id = ObjectId()
    data = c.RegisterRequest(name="Commuter", password="example-password", email="test@gmail.com", code="012345")
    session = await c.register(data, db)
    assert decode_token(session["access_token"])["role"] == "commuter"
    query = db.commuter_codes.find_one_and_delete.call_args.args[0]
    assert query["tag"] == c.digest(c.digest("register:" + data.email) + data.code)
    assert query["tries"] == {"$lt": 5} and "$gt" in query["expires"]
    with pytest.raises(HTTPException):
        await c.register(data, db)
    db.users.insert_one.assert_awaited_once()


async def test_unverified_google(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client")
    with patch.object(c, "verify_oauth2_token", return_value={"email": "test@gmail.com", "sub": "123"}):
        with pytest.raises(HTTPException) as err:
            await c.google(c.GoogleLogin(credential="test"), AsyncMock())
        assert err.value.status_code == 403


async def test_registration_requires_valid_code(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "fixture")
    monkeypatch.setenv("BREVO_SENDER_EMAIL", "test@example.org")
    db = AsyncMock()
    db.commuter_codes.find_one_and_delete.return_value = None
    fields = dict(email="test@example.org", name="Test", password="example-password")
    with pytest.raises(ValidationError):
        c.RegisterRequest(**fields)
    with pytest.raises(HTTPException) as err:
        await c.register(c.RegisterRequest(**fields, code="123456"), db)
    assert err.value.status_code == 401
    db.users.insert_one.assert_not_awaited()
    db.users.find_one_and_update.assert_not_awaited()


async def test_legacy_password_verification(monkeypatch):
    monkeypatch.setenv("BREVO_API_KEY", "fixture")
    monkeypatch.setenv("BREVO_SENDER_EMAIL", "test@example.org")
    db = AsyncMock()
    data = c.RegisterRequest(name="Test", email="test@example.org", password="example-password", code="123456")
    account = {"email": data.email, "password_hash": hash_password(data.password),
               "_id": ObjectId(), "is_active": 1, "role": "commuter"}
    db.users.find_one.return_value = account
    async def database():
        yield db
    monkeypatch.setattr(routes, "get_db", database)
    credentials = routes.LoginRequest(email=data.email, password=data.password)
    with pytest.raises(HTTPException) as err:
        await routes.login(credentials)
    assert err.value.status_code == 403
    db.users.find_one_and_update.return_value = account
    result = await c.register(data, db)
    assert result["user"]["id"] == str(account["_id"])
    changes = db.users.find_one_and_update.call_args.args[1]["$set"]
    assert set(changes) == {"otp_verified_at"}
    account.update(changes)
    assert (await routes.login(credentials))["user"]["id"] == result["user"]["id"]
    db.users.insert_one.assert_not_awaited()


async def test_retired_code_login_route():
    from app.main import app
    paths = [route.path for route in app.routes]
    assert "/auth/commuter/verify" not in paths
    assert paths.count("/auth/register") == 1
