from __future__ import annotations

import pytest

from app.auth.auth import (
    TOKEN_TYPE_ACCESS,
    TOKEN_TYPE_REFRESH,
    create_access_token,
    create_refresh_token,
    decode_token,
)


def test_access_token_is_typed_access() -> None:
    payload = decode_token(create_access_token("u1", "a@b.c", "commuter", "A"))
    assert payload["type"] == TOKEN_TYPE_ACCESS


def test_refresh_token_is_typed_refresh() -> None:
    payload = decode_token(create_refresh_token("u1"))
    assert payload["type"] == TOKEN_TYPE_REFRESH


@pytest.mark.parametrize("token_type", [TOKEN_TYPE_REFRESH, "qr_ticket", "anything-new"])
def test_only_access_tokens_authenticate(token_type: str) -> None:
    """Allow-list behaviour: a future token type can't silently become a session."""
    from fastapi.testclient import TestClient

    from app.auth.auth import create_token
    from app.main import app

    token = create_token({"sub": "u1", "type": token_type}, 3600)
    with TestClient(app) as client:
        response = client.get("/votes/my", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
