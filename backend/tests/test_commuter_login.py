from unittest.mock import AsyncMock, patch
import pytest
from fastapi import HTTPException
from bson import ObjectId
from app.auth import commuter as c
from app.auth.auth import decode_token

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
    db.users.find_one_and_update.return_value = {"role": "commuter", "_id": ObjectId(), "email": "test@gmail.com"}
    data = c.Verification(email="test@gmail.com", code="012345")
    session = await c.verify(data, db)
    assert decode_token(session["access_token"])["role"] == "commuter"
    query = db.commuter_codes.find_one_and_delete.call_args.args[0]
    assert query["tag"] == c.digest(c.digest(data.email) + data.code)
    assert query["tries"] == {"$lt": 5} and "$gt" in query["expires"]
    with pytest.raises(HTTPException):
        await c.verify(data, db)


async def test_unverified_google(monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client")
    with patch.object(c, "verify_oauth2_token", return_value={"email": "test@gmail.com", "sub": "123"}):
        with pytest.raises(HTTPException) as err:
            await c.google(c.GoogleLogin(credential="test"), AsyncMock())
        assert err.value.status_code == 403
