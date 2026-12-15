"""Operational and security audit logging for administrators."""
import logging
from datetime import datetime, timezone
from typing import Any

from app.db.database import db_available, get_db

logger = logging.getLogger("bmtc.services.audit")


async def record(
    action: str,
    *,
    actor_id: str | None = None,
    target_id: str | None = None,
    detail: dict[str, Any] | None = None,
) -> None:
    """Persist a security/admin audit event. Never breaks caller flow if DB is down."""
    if not db_available():
        return
    try:
        async for db in get_db():
            await db.audit_events.insert_one({
                "action": action,
                "actor_id": actor_id,
                "target_id": target_id,
                "detail": detail or {},
                "created_at": datetime.now(timezone.utc),
            })
            return
    except Exception:
        logger.exception("Failed to record audit event action=%s", action)


async def recent(limit: int = 100, action: str = "") -> list[dict[str, Any]]:
    query = {"action": action} if action else {}
    async for db in get_db():
        cursor = db.audit_events.find(query).sort("created_at", -1).limit(limit)
        rows = []
        async for row in cursor:
            row.pop("_id", None)
            row["created_at"] = row["created_at"].isoformat()
            rows.append(row)
        return rows
    return []
