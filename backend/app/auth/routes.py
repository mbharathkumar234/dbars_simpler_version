from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from app.api.activity import record
from typing import Any

from bson import ObjectId
from pymongo import ReturnDocument
from bson.errors import InvalidId
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field

from app.auth.auth import (
    create_access_token,
    TOKEN_TYPE_REFRESH,
    create_refresh_token,
    decode_token,
    get_current_user,
    hash_password,
    needs_rehash,
    verify_password,
)
from app.db.database import get_account_db, get_db
from app.services import audit_service
from typing import Literal
from app.api.votes import LocationFix, boarding_stop
from app.services.commute import ClockTime, StopName, routes_for

logger = logging.getLogger("bmtc.auth.routes")

router = APIRouter(prefix="/auth", tags=["auth"])


def _parse_oid(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except InvalidId as exc:
        raise HTTPException(status_code=401, detail="Invalid user id in token.") from exc


class DailyRoute(BaseModel):
    slot: Literal["1", "2"]
    current_stop: StopName
    destination: StopName
    leave: ClockTime
    location: LocationFix


async def read_profile(db, user):
    uid = _parse_oid(user["sub"])
    account = await db.users.find_one({"_id": uid}, {"favorite_commute": 1})
    if account is None:
        raise HTTPException(404, "Account not found.")
    return {"_id": uid, "favorite_commute": account.get("favorite_commute")}


@router.get("/me/commute")
async def get_commute(user: dict = Depends(get_current_user), db=Depends(get_db)) -> dict:
    profile = await read_profile(db, user)
    return {"routes": routes_for(profile["favorite_commute"])}


async def update_route(db, user, slot, route=None):
    # Edit only the requested slot, so concurrent changes to the other survive.
    # Null and legacy profiles need conversion before dot notation is safe.
    field = f"favorite_commute.{slot}"
    updated = await db.users.find_one_and_update(
        {"_id": _parse_oid(user["sub"]), "favorite_commute.outbound": {"$exists": False},
         "$or": [{"favorite_commute": {"$exists": False}}, {"favorite_commute": {"$type": "object"}}]},
        {"$set": {field: route}} if route else {"$unset": {field: ""}},
        projection={"favorite_commute": 1}, return_document=ReturnDocument.AFTER,
    )
    if updated is not None:
        return {"routes": routes_for(updated.get("favorite_commute"))}

    previous = await read_profile(db, user)
    routes = routes_for(previous["favorite_commute"]).copy()
    if route:
        routes[slot] = route
    else:
        routes.pop(slot, None)
    # Avoid overwriting another save made on a second device.
    result = await db.users.update_one(previous, {"$set": {"favorite_commute": routes}})
    if not result.matched_count:
        raise HTTPException(409, "Your favourites changed. Refresh and try again.")
    return {"routes": routes}


@router.put("/me/commute")
async def save_commute(payload: DailyRoute, request: Request,
                       user: dict = Depends(get_current_user), db=Depends(get_db)) -> dict:
    predictor = request.app.state.predictor
    origin = payload.current_stop.strip().casefold()
    stops = [s for s in predictor.distance_service.physical_stops if s.stop_name.casefold() == origin]
    stop = boarding_stop(payload.location, stops, action="Saving a commute")
    destination = payload.destination.strip()
    if destination not in predictor.stop_names or destination.casefold() == origin:
        raise HTTPException(422, "Choose a different destination from the stop suggestions.")
    route = dict(current_stop=stop.stop_name, destination=destination, leave=payload.leave)
    return await update_route(db, user, payload.slot, route)


@router.delete("/me/commute")
async def forget_commute(slot: Literal["1", "2"], user: dict = Depends(get_current_user), db=Depends(get_db)) -> dict:
    return await update_route(db, user, slot)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class RefreshTokenRequest(BaseModel):
    refresh_token: str = Field(..., min_length=10, max_length=4096)


def _format_user(user_doc: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": str(user_doc.get("_id", "")),
        "email": user_doc.get("email", ""),
        "name": user_doc.get("name", ""),
        "role": user_doc.get("role", "commuter"),
        "preferred_lang": user_doc.get("preferred_lang", "en"),
        "reliability": user_doc.get("reliability", 1.0),
    }


def session_for(user: dict, background: BackgroundTasks | None, method: str) -> dict:
    if background is not None:
        background.add_task(record, str(user["_id"]), user.get("role", "commuter"), method, datetime.now(timezone.utc))
    user_id_str = str(user["_id"])
    token_version = int(user.get("token_version", 0))
    access_token = create_access_token(
        user_id=user_id_str,
        email=user["email"],
        role=user.get("role", "commuter"),
        name=user.get("name", ""),
        token_version=token_version,
    )
    refresh_token = create_refresh_token(user_id=user_id_str, token_version=token_version)

    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "user": _format_user(user),
    }


@router.post("/login")
async def login(payload: LoginRequest, background: BackgroundTasks = None) -> dict[str, Any]:
    """Authenticate user with email and password."""
    email = payload.email.lower().strip()
    async for db in get_account_db():
        user = await db.users.find_one({"email": email})
        if not user or not await asyncio.to_thread(verify_password, payload.password, user.get("password_hash", "")):
            await audit_service.record("auth.login_failed", target_id=str(user["_id"]) if user else None)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid email or password.",
            )

        if not user.get("is_active", 1):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User account is inactive.",
            )

        if user.get("role", "commuter") == "commuter" and not user.get("otp_verified_at"):
            raise HTTPException(403, "Verify your email on Register using your existing password first.")

        if needs_rehash(user.get("password_hash", "")):
            await db.users.update_one(
                {"_id": user["_id"], "password_hash": user["password_hash"]},
                {"$set": {"password_hash": await asyncio.to_thread(hash_password, payload.password)}},
            )

        return session_for(user, background, "password")

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Database unavailable.",
    )


@router.get("/me")
async def get_me(current_user: dict[str, Any] = Depends(get_current_user)) -> dict[str, Any]:
    """Return current authenticated user profile."""
    from bson import ObjectId
    from bson.errors import InvalidId

    user_id = current_user.get("sub", "")
    async for db in get_db():
        try:
            oid = ObjectId(user_id)
        except InvalidId:
            raise HTTPException(status_code=400, detail="Invalid user id in token.")

        user = await db.users.find_one({"_id": oid})
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        if not user.get("is_active", 1):
            raise HTTPException(status_code=403, detail="User account is inactive.")
        return {"user": _format_user(user)}

    return {
        "user": {
            "id": current_user.get("sub", ""),
            "email": current_user.get("email", ""),
            "name": current_user.get("name", ""),
            "role": current_user.get("role", "commuter"),
            "preferred_lang": "en",
            "reliability": 1.0,
        }
    }


@router.post("/refresh")
async def refresh_token(payload: RefreshTokenRequest) -> dict[str, Any]:
    """Issue a new access token using a valid refresh token."""
    token_payload = decode_token(payload.refresh_token)
    if token_payload.get("type") != TOKEN_TYPE_REFRESH:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Provided token is not a refresh token.",
        )

    user_id = token_payload.get("sub")
    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid refresh token payload.",
        )

    from bson import ObjectId
    from bson.errors import InvalidId

    async for db in get_db():
        try:
            oid = ObjectId(user_id)
        except InvalidId:
            raise HTTPException(status_code=400, detail="Invalid user id in token.")

        user = await db.users.find_one({"_id": oid})
        if not user:
            raise HTTPException(status_code=404, detail="User not found.")
        if not user.get("is_active", 1):
            raise HTTPException(status_code=403, detail="User account is inactive.")
        current_version = int(user.get("token_version", 0))
        if int(token_payload.get("ver", 0)) != current_version:
            raise HTTPException(status_code=401, detail="Session has been revoked.")

        new_access_token = create_access_token(
            user_id=str(user["_id"]),
            email=user["email"],
            role=user.get("role", "commuter"),
            name=user.get("name", ""),
            token_version=current_version,
        )
        new_refresh_token = create_refresh_token(
            user_id=str(user["_id"]),
            token_version=current_version,
        )
        return {
            "access_token": new_access_token,
            "refresh_token": new_refresh_token,
            "token_type": "bearer",
            "user": _format_user(user),
        }

    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail="Database unavailable.",
    )
