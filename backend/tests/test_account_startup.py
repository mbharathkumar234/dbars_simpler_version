import asyncio
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from pymongo.errors import OperationFailure

from app.db import database


@pytest.fixture
def directory(monkeypatch):
    db = AsyncMock()
    client = MagicMock()
    client.__getitem__.return_value = db
    monkeypatch.setattr(database, "_get_client", lambda: client)
    monkeypatch.setattr(database, "_initialized", False)
    monkeypatch.setattr(database, "_unavailable", False)
    monkeypatch.setattr(database, "_index_task", None)
    return db


@pytest.mark.asyncio
async def test_only_accounts_open_before_vote_constraints(directory):
    release = asyncio.Event()

    async def slow_index(*args):
        await release.wait()

    directory.votes.create_indexes.side_effect = slow_index
    await database.init_db(defer_indexes=True)
    directory.users.create_index.assert_awaited_once_with("email", unique=True)
    assert await anext(database.get_account_db()) is directory
    waiting = asyncio.create_task(anext(database.get_db()))
    await asyncio.sleep(0)
    assert not waiting.done()
    waiting.cancel()
    with pytest.raises(asyncio.CancelledError):
        await waiting
    release.set()
    assert await anext(database.get_db()) is directory
    assert database.db_available()


@pytest.mark.asyncio
@pytest.mark.parametrize("collection", ["users", "votes"])
async def test_failed_constraints_close_access(directory, collection):
    call = directory.users.create_index if collection == "users" else directory.votes.create_indexes
    call.side_effect = OperationFailure("index conflict")
    await database.init_db(defer_indexes=True)
    for provider in (database.get_db, database.get_account_db):
        with pytest.raises(HTTPException) as exc:
            await anext(provider())
        assert exc.value.status_code == 503
