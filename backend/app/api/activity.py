"""Admin-only engagement metrics. Activity rows share the 90-day usage_events TTL."""
import logging
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, Depends, Query

from app.auth.auth import UserRole, get_current_user, require_role
from app.db.database import get_db
from app.services.commute import IST

router = APIRouter()
logger = logging.getLogger(__name__)


def day_key(at):
    # Motor returns naive UTC datetimes by default.
    return at.replace(tzinfo=at.tzinfo or timezone.utc).astimezone(IST).date().isoformat()


async def record(user_id: str, role: str, event: str, at: datetime):
    """Keep at most one presence/search summary per account per day."""
    try:
        async for db in get_db():
            common = {"user_id": user_id, "role": role}
            if event not in {"visit", "search"}:
                await db.usage_events.insert_one({
                    **common, "event_type": "login", "method": event, "created_at": at,
                })
                await db.users.update_one({"_id": ObjectId(user_id)}, {
                    "$inc": {"login_count": 1}, "$max": {"last_login": at},
                })
            updates = {
                "$setOnInsert": {**common, "event_type": "activity", "created_at": at},
                "$max": {"last_seen": at},
            }
            if event == "search":
                updates["$min"] = {"first_search": at}
            await db.usage_events.update_one(
                {"_id": f"activity:{user_id}:{day_key(at)}"}, updates, upsert=True,
            )
    except Exception:
        logger.exception("Activity recording failed")


@router.post("/auth/me/activity", status_code=204)
async def visit(background: BackgroundTasks, user: dict = Depends(get_current_user)):
    background.add_task(record, user["sub"], user["role"], "visit", datetime.now(timezone.utc))


def summarize(days, activity, votes):
    active, voters, converted = defaultdict(set), defaultdict(set), defaultdict(set)
    searches = {}
    for row in activity:
        if row["role"] != "commuter":
            continue
        day, uid = day_key(row["created_at"]), row["user_id"]
        active[day].add(uid)
        if row.get("first_search"):
            searches[day, uid] = row["first_search"]
    for vote in votes:
        day, uid = day_key(vote["created_at"]), vote["user_id"]
        active[day].add(uid)
        voters[day].add(uid)
        first = searches.get((day, uid))
        if first and first < vote["created_at"]:
            converted[day].add(uid)
    visits = Counter(uid for day in days for uid in active[day])
    total_searchers = len({uid for _, uid in searches})
    total_converted = len(set().union(*converted.values()))
    return {
        "daily": [{"day": d, "active": len(active[d]), "voters": len(voters[d])} for d in days],
        "active": len(visits), "returning": sum(count > 1 for count in visits.values()),
        "voters": len(set().union(*voters.values())), "searchers": total_searchers,
        "converted": total_converted,
        "conversion": round(100 * total_converted / total_searchers, 1) if total_searchers else None,
    }


@router.get("/admin/activity")
async def report(days: int = Query(7, ge=1, le=30),
                 user: dict = Depends(require_role(UserRole.ADMIN)), db=Depends(get_db)):
    now = datetime.now(IST)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=days - 1)
    dates = [(start.date() + timedelta(days=i)).isoformat() for i in range(days)]
    period = {"created_at": {"$gte": start, "$lte": now}}
    events = db.usage_events
    activity = [r async for r in events.find({**period, "event_type": "activity"})]
    votes = [r async for r in db.votes.find(
        {**period, "accepted": True, "is_flagged": 0}, {"created_at": 1, "user_id": 1})]
    metrics = summarize(dates, activity, votes)
    logins = {**period, "event_type": "login"}
    methods = {r["_id"]: r["count"] async for r in events.aggregate([
        {"$match": logins}, {"$group": {"_id": "$method", "count": {"$sum": 1}}},
    ])}
    history = [r async for r in events.find(logins).sort("created_at", -1).limit(100)]
    recent = now.astimezone(timezone.utc).replace(tzinfo=None) - timedelta(minutes=5)
    online = {r["user_id"] async for r in events.find(
        {"event_type": "activity", "created_at": {"$gte": now - timedelta(days=2)},
         "last_seen": {"$gte": recent}}, {"user_id": 1})}
    ids = online | {r["user_id"] for r in history}
    accounts = {str(r["_id"]): r async for r in db.users.find(
        {"_id": {"$in": [ObjectId(uid) for uid in ids if ObjectId.is_valid(uid)]}},
        {"name": 1, "email": 1, "role": 1})}
    return {**metrics, "methods": methods, "online": len(online),
            "online_users": [accounts[uid]["email"] for uid in sorted(online) if uid in accounts],
            "history": [{"email": accounts.get(r["user_id"], {}).get("email", "Removed account"),
                         "role": r["role"], "method": r["method"],
                         "at": r["created_at"].replace(tzinfo=timezone.utc).isoformat(),
                         "online": r["user_id"] in online} for r in history]}
