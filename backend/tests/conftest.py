"""Shared test fixtures."""
from __future__ import annotations

import pytest


@pytest.fixture(scope="module")
def staff_directory():
    """Only replace the account lookup. Still verify signed tokens and role checks."""
    from bson import ObjectId
    from unittest.mock import AsyncMock, patch

    ids = {role: ObjectId() for role in ("admin", "depot_manager", "commuter")}
    accounts = {uid: {"role": role, "is_active": 1} for role, uid in ids.items()}
    db = AsyncMock()
    db.users.find_one.side_effect = lambda query, projection: accounts.get(query["_id"])

    async def directory():
        yield db

    with patch("app.db.database.get_db", directory):
        yield ids
