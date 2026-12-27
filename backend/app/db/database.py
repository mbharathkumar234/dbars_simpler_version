from __future__ import annotations

import asyncio
import logging
import os
from typing import AsyncGenerator

from fastapi import HTTPException, status
from motor.motor_asyncio import AsyncIOMotorClient
from pymongo import IndexModel
from pymongo.errors import PyMongoError

logger = logging.getLogger("bmtc.db")

MONGO_URI = os.getenv("MONGO_URI", "mongodb://localhost:27017")
DB_NAME = os.getenv("MONGO_DB_NAME", "bmtc")
# The driver's own default (30s) makes a missing/unreachable MongoDB hang
# the whole app for half a minute before failing. This project's core
# route-prediction feature needs no database at all (see init_db()'s
# docstring), so an absent Mongo instance should degrade the
# account/voting/admin features quickly and clearly instead.
MONGO_SERVER_SELECTION_TIMEOUT_MS = int(os.getenv("MONGO_SERVER_SELECTION_TIMEOUT_MS", "3000"))

_client: AsyncIOMotorClient | None = None
_init_lock = asyncio.Lock()
_index_task: asyncio.Task | None = None
_initialized = False
_unavailable = False  # set once we've confirmed Mongo can't be reached


def _get_client() -> AsyncIOMotorClient:
    global _client
    if not _client:
        credentials = {}
        if os.getenv("MONGO_USERNAME"):
            credentials = {"username": os.environ["MONGO_USERNAME"], "password": os.environ["MONGO_PASSWORD"]}
        _client = AsyncIOMotorClient(
            MONGO_URI, serverSelectionTimeoutMS=MONGO_SERVER_SELECTION_TIMEOUT_MS, **credentials
        )
    return _client


async def _prepare_indexes(db) -> None:
    global _unavailable
    try:
        await asyncio.gather(
            db.votes.create_indexes([
                IndexModel([("current_stop", 1), ("destination", 1)]),
                IndexModel([("created_at", -1)]),
                IndexModel("user_id"),
                IndexModel([("user_id", 1), ("boarding_key", 1), ("service_day", 1)],
                           unique=True, partialFilterExpression={"accepted": True}),
            ]),
            db.predictions.create_index("user_id"),
            db.favorites.create_index([("user_id", 1), ("current_stop", 1), ("destination", 1)], unique=True),
            db.notifications.create_index([("user_id", 1), ("is_read", 1)]),
            db.bus_positions.create_index("bus_number"),
            db.crowd_reports.create_indexes([
                IndexModel([("route_number", 1), ("created_at", -1)]),
                IndexModel([("user_id", 1), ("route_number", 1), ("created_at", -1)]),
            ]),
            db.service_alerts.create_indexes([
                IndexModel([("status", 1), ("created_at", -1)]),
                IndexModel("affected_routes"), IndexModel("affected_stops"),
            ]),
            db.trip_shares.create_indexes([
                IndexModel("code", unique=True), IndexModel("expires_at", expireAfterSeconds=0),
            ]),
            db.usage_events.create_indexes([
                IndexModel([("event_type", 1), ("created_at", -1)]),
                IndexModel("created_at", expireAfterSeconds=90 * 24 * 60 * 60),
            ]),
            db.audit_events.create_indexes([
                IndexModel([("created_at", -1)]),
                IndexModel([("action", 1), ("created_at", -1)]),
            ]),
            db.commuter_codes.create_index("expires", expireAfterSeconds=0),
        )
        logger.info("Application indexes ready")
    except PyMongoError as exc:
        _unavailable = True
        logger.error("Application index setup failed (%s)", type(exc).__name__)


async def init_db(*, defer_indexes: bool = False) -> None:
    """Set up MongoDB collections/indexes if MongoDB is reachable. Safe to call multiple times.

    IMPORTANT: the bus-route-prediction feature (BMTCBusPredictor) is
    CSV/in-memory only and needs no database whatsoever -- only the
    account, voting, and admin/depot features use MongoDB.
    Previously, a missing MongoDB instance crashed (or, worse, hung for the
    driver's 30s default timeout and then crashed) the ENTIRE app at
    startup, taking the route predictor down with it even though it has no
    actual dependency on a database. Now: a failure here is caught and
    logged, and only the features that genuinely need MongoDB are
    affected (see get_db(), which returns a clear 503 for them) -- see
    main.py, which trains the predictor first, independent of this call's
    outcome.
    """
    global _initialized, _unavailable, _index_task
    if _initialized:
        return
    async with _init_lock:
        if _initialized:
            return

        db = _get_client()[DB_NAME]
        try:
            # Creating the unique account index also authenticates the connection.
            stage = "account index"
            await db.users.create_index("email", unique=True)
            if defer_indexes:
                _index_task = asyncio.create_task(_prepare_indexes(db))
            else:
                await _prepare_indexes(db)
        except PyMongoError as exc:
            _unavailable = True
            message = str((getattr(exc, "details", None) or {}).get("errmsg", "")).lower()
            reason = next((hint for hint in ("bad auth", "authentication failed", "not authorized",
                                             "not allowed", "not supported", "quota", "limit")
                           if hint in message), "unspecified")
            logger.warning("Database bootstrap stage=%s reason=%s expected_database=%s", stage, reason,
                           DB_NAME == "dbars_public")
            logger.warning(
                "MongoDB initialization failed (%s, code=%s, category=%s). Account, voting, and "
                "admin/depot features will return 503 until it is available. Route "
                "prediction is unaffected -- it does not use a database.",
                type(exc).__name__, getattr(exc, "code", None),
                (getattr(exc, "details", None) or {}).get("codeName", "unknown"),
            )
            return

        if _unavailable:
            return
        _initialized = True
        logger.info("Account index ready for database %s", DB_NAME)


def db_available() -> bool:
    """True once init_db() has confirmed MongoDB is reachable and set up."""
    return _initialized and not _unavailable


async def get_account_db() -> AsyncGenerator:
    """Only sign-in and the startup probe may run before the other indexes exist."""
    if not db_available():
        raise HTTPException(503, "Account database unavailable.")
    yield _get_client()[DB_NAME]


async def get_db() -> AsyncGenerator:
    """Yield a MongoDB database handle for routes that need one.

    Raises a clear 503 (instead of letting a request hang on a connection
    attempt, or surface an opaque timeout error) if MongoDB was never
    reachable at startup.
    """
    if _index_task is not None:
        # A disconnected request must not cancel the shared initialization.
        await asyncio.shield(_index_task)
    if _unavailable:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "This feature requires a database connection, which is currently "
                "unavailable. Bus route prediction does not require a database and "
                "is unaffected."
            ),
        )
    yield _get_client()[DB_NAME]


async def close_db() -> None:
    """Close MongoDB connection pool."""
    global _client, _initialized, _unavailable, _index_task
    if _index_task is not None:
        await _index_task
        _index_task = None
    if _client:
        _client.close()
        _client = None
    _initialized = False
    _unavailable = False
    logger.info("MongoDB connection closed")
