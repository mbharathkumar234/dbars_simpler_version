"""Security hardening and regression tests."""
from __future__ import annotations

import hashlib
import json
import os
from base64 import urlsafe_b64encode
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from bson import ObjectId
from fastapi import HTTPException
from fastapi.testclient import TestClient
from pydantic import ValidationError
from starlette.requests import Request

from app.auth import routes as auth_routes
from app.auth.auth import (
    SECRET_KEY,
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.core.rate_limit import RateLimitMiddleware, get_client_ip
from app.main import _seed_default_admin, app
from app.models.schemas import TrustedContact
from app.tracking.adapters import GtfsRealtimeFeed, HttpJsonFeed


@pytest.fixture(scope="module")
def client():
    with TestClient(app) as test_client:
        yield test_client


def test_password_hashing_uses_600k_and_supports_legacy() -> None:
    modern = hash_password("StrongPass!23")
    assert modern.startswith("pbkdf2_sha256$600000$")
    assert verify_password("StrongPass!23", modern)
    assert not verify_password("wrong", modern)
    assert not needs_rehash(modern)

    salt = os.urandom(16)
    legacy_dk = hashlib.pbkdf2_hmac("sha256", b"LegacyPass!23", salt, 100_000)
    legacy_hash = f"{salt.hex()}:{legacy_dk.hex()}"
    assert verify_password("LegacyPass!23", legacy_hash)
    assert needs_rehash(legacy_hash)


def test_jwt_rejects_unexpected_alg_and_hides_internal_errors() -> None:
    header = urlsafe_b64encode(json.dumps({"alg": "none", "typ": "JWT"}).encode()).rstrip(b"=").decode()
    payload = urlsafe_b64encode(json.dumps({"sub": "u1", "exp": 9999999999}).encode()).rstrip(b"=").decode()
    with pytest.raises(HTTPException) as exc:
        decode_token(f"{header}.{payload}.sig")
    assert exc.value.status_code == 401
    assert exc.value.detail == "Invalid or expired token."


@pytest.mark.asyncio
async def test_refresh_rejects_inactive_and_revoked_versions_and_rotates(monkeypatch) -> None:
    oid = ObjectId()
    db = AsyncMock()

    async def fake_db():
        yield db

    monkeypatch.setattr(auth_routes, "get_db", fake_db)

    # Inactive account must be rejected on refresh
    db.users.find_one.return_value = {"_id": oid, "email": "a@b.com", "role": "commuter", "is_active": 0, "token_version": 0}
    with pytest.raises(HTTPException) as err:
        await auth_routes.refresh_token(auth_routes.RefreshTokenRequest(refresh_token=create_refresh_token(str(oid), 0)))
    assert err.value.status_code == 403

    # Revoked token_version must be rejected
    db.users.find_one.return_value = {"_id": oid, "email": "a@b.com", "role": "commuter", "is_active": 1, "token_version": 2}
    with pytest.raises(HTTPException) as err:
        await auth_routes.refresh_token(auth_routes.RefreshTokenRequest(refresh_token=create_refresh_token(str(oid), 1)))
    assert err.value.status_code == 401

    # Valid refresh rotates refresh_token
    res = await auth_routes.refresh_token(auth_routes.RefreshTokenRequest(refresh_token=create_refresh_token(str(oid), 2)))
    assert "access_token" in res and "refresh_token" in res
    assert decode_token(res["refresh_token"])["ver"] == 2


def test_public_directions_never_leaks_api_key(client, monkeypatch) -> None:
    from app.api import routes as api_routes
    import dataclasses

    secret_key = "AIzaSySecretTestKeyDoNotLeak"
    monkeypatch.setattr(api_routes, "settings", dataclasses.replace(api_routes.settings, google_maps_api_key=secret_key))

    async def failing_get(*args, **kwargs):
        req = httpx.Request("GET", f"https://maps.googleapis.com/maps/api/directions/json?key={secret_key}")
        raise httpx.ConnectError("boom", request=req)

    token = create_access_token("u1", "u@b.com", "commuter", "User")
    with patch.object(httpx.AsyncClient, "get", side_effect=failing_get):
        resp = client.post(
            "/directions",
            json={"current_stop": "Silk Board", "destination": "Marathahalli"},
            headers={"Authorization": f"Bearer {token}"},
        )
    assert resp.status_code == 502
    assert secret_key not in resp.text


def test_sms_query_bounds_and_security_headers(client) -> None:
    oversized = client.post("/sms/query", json={"text": "x" * 321})
    assert oversized.status_code == 422

    health = client.get("/health")
    assert health.status_code == 200
    assert health.headers.get("x-content-type-options") == "nosniff"
    assert health.headers.get("x-frame-options") == "DENY"
    assert health.headers.get("referrer-policy") == "strict-origin-when-cross-origin"

    auth_opts = client.get("/auth/commuter/options")
    assert auth_opts.headers.get("cache-control") == "no-store"


def test_admin_toggle_prevents_self_deactivation(client, monkeypatch) -> None:
    db = AsyncMock()
    db.users.find_one.return_value = {"role": "admin", "is_active": 1}
    async def fixture():
        yield db
    monkeypatch.setattr("app.db.database.get_db", fixture)
    admin_id = str(ObjectId())
    token = create_access_token(admin_id, "admin@bmtc.gov.in", "admin", "Admin")
    resp = client.put(f"/admin/users/{admin_id.upper()}/toggle-active", headers={"Authorization": f"Bearer {token}"})
    assert resp.status_code == 400


def test_trusted_contact_phone_and_adapter_url_validation() -> None:
    ok = TrustedContact(name="Mom", phone="+91 98765-43210")
    assert ok.phone == "+91 98765-43210"
    with pytest.raises(ValidationError):
        TrustedContact(name="Bad", phone="123;javascript:alert(1)")

    with pytest.raises(ValueError):
        GtfsRealtimeFeed("file:///etc/passwd")
    with pytest.raises(ValueError):
        HttpJsonFeed("ftp://example.invalid/feed")


def test_proxy_ip_resolution_and_body_size_limit(client) -> None:
    scope = {
        "type": "http",
        "headers": [(b"x-forwarded-for", b"198.51.100.1, 203.0.113.9")],
        "client": ("10.0.0.1", 12345),
    }
    req = Request(scope)
    assert get_client_ip(req, trust_proxy_headers=True) == "203.0.113.9"
    assert get_client_ip(req, trust_proxy_headers=False) == "10.0.0.1"

    oversized = client.post("/predict", content=b"{}", headers={"Content-Length": str(2 * 1024 * 1024)})
    assert oversized.status_code == 413


@pytest.mark.asyncio
async def test_rate_limiter_strict_auth_bucket() -> None:
    async def ok_app(scope, receive, send):
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    limiter = RateLimitMiddleware(ok_app, max_requests_per_minute=100, auth_max_requests_per_minute=2)
    sent: list[dict] = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(msg):
        sent.append(msg)

    scope = {"type": "http", "method": "POST", "path": "/auth/login", "headers": [], "client": ("127.0.0.1", 9000)}
    await limiter(scope, receive, send)
    await limiter(scope, receive, send)
    sent.clear()
    await limiter(scope, receive, send)
    assert sent[0]["status"] == 429


@pytest.mark.asyncio
async def test_seed_default_admin_blocks_default_depot_password_in_prod(monkeypatch) -> None:
    monkeypatch.setenv("SEED_DEFAULT_ADMIN", "true")
    monkeypatch.setenv("ENV", "production")
    monkeypatch.setenv("DEFAULT_ADMIN_PASSWORD", "VeryStrongAdminPass!99")
    monkeypatch.setenv("DEFAULT_DEPOT_PASSWORD", "depot123")
    with pytest.raises(ValueError, match="default passwords in production"):
        await _seed_default_admin()


def test_mounted_recovery_and_stream_limit():
    from fastapi import FastAPI
    api = FastAPI()
    api.add_middleware(RateLimitMiddleware, auth_max_requests_per_minute=1, max_body_bytes=12)

    @api.post("/auth/password-reset/send")
    async def recover(request: Request):
        return (await request.body()).decode()

    site = FastAPI()
    site.mount("/dbars-api", api)
    client = TestClient(site)
    path = "/dbars-api/auth/password-reset/send"
    assert client.post(path, content=b"ok").json() == "ok"
    assert client.post(path, content=b"ok").status_code == 429
    assert client.post("/dbars-api/other", content=iter([b"a" * 8, b"b" * 8])).status_code == 413


def test_sensitive_validation_and_cors():
    from app.db.database import get_db
    from app.main import create_app
    api = create_app()
    api.dependency_overrides[get_db] = lambda: AsyncMock()
    client = TestClient(api)
    marker = "test-private-value"
    response = client.post("/auth/password-reset", json={"password": marker, "code": marker})
    assert response.status_code == 422 and marker not in response.text
    assert response.headers["cache-control"] == "no-store"
    headers = {"Origin": "https://unexpected.invalid", "Access-Control-Request-Method": "POST"}
    assert client.options("/auth/login", headers=headers).status_code == 400
    headers["Origin"] = "https://dbars-bengaluru.onrender.com"
    response = client.options("/auth/login", headers=headers)
    assert response.headers["access-control-allow-origin"] == headers["Origin"]
    assert "access-control-allow-credentials" not in response.headers


def test_production_config(monkeypatch):
    from dataclasses import replace
    from app import main
    settings = replace(main.settings, environment="production", jwt_secret_key="short")
    monkeypatch.setattr(main, "settings", settings)
    with pytest.raises(RuntimeError, match="JWT_SECRET_KEY"):
        main.create_app()
    settings = replace(settings, jwt_secret_key=os.urandom(32).hex(), cors_origins=("*",))
    monkeypatch.setattr(main, "settings", settings)
    with pytest.raises(RuntimeError, match="CORS_ORIGINS"):
        main.create_app()
    monkeypatch.setattr(main, "settings", replace(settings, cors_origins=("https://example.org",)))
    client = TestClient(main.create_app())
    response = client.get("/openapi.json")
    assert response.status_code == 404
    assert "max-age=" in response.headers["strict-transport-security"]
    preflight = {"Origin": "https://dbars-bengaluru.onrender.com", "Access-Control-Request-Method": "POST"}
    assert client.options("/auth/login", headers=preflight).status_code == 400


@pytest.mark.asyncio
async def test_failed_login_records_no_credentials(monkeypatch):
    db = AsyncMock()
    db.users.find_one.return_value = None

    async def directory():
        yield db

    monkeypatch.setattr(auth_routes, "get_account_db", directory)
    audit = AsyncMock()
    monkeypatch.setattr(auth_routes.audit_service, "record", audit)
    from types import SimpleNamespace
    payload = SimpleNamespace(email="test@example.org", password="private-example")
    with pytest.raises(HTTPException) as caught:
        await auth_routes.login(payload, background=None)
    assert caught.value.status_code == 401
    audit.assert_awaited_once_with("auth.login_failed", target_id=None)


def test_login_rejects_structured_fields_before_lookup():
    from app.main import create_app
    with patch.object(auth_routes, "get_account_db") as lookup:
        response = TestClient(create_app()).post("/auth/login", json={"email": {"name": "value"}, "password": "private-example"})
        assert response.status_code == 422
        lookup.assert_not_called()
        assert "private-example" not in response.text
