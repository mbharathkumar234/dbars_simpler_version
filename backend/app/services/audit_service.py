"""Read historical operational audit records for administrators."""
from typing import Any

from app.db.database import get_db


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
