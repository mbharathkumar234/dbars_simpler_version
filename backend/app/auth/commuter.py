"""Optional commuter-only authentication. No provider calls during startup."""
import asyncio
from typing import Literal
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from pydantic import BaseModel, EmailStr, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.auth.auth import SECRET_KEY, hash_password, verify_password
from app.auth.routes import session_for
from app.db.database import get_db

router = APIRouter(prefix="/auth", tags=["auth"])


@router.get("/commuter/options")
def options():
    return {"google": os.getenv("GOOGLE_CLIENT_ID", "").strip(),
            "otp": bool(os.getenv("BREVO_API_KEY") and os.getenv("BREVO_SENDER_EMAIL"))}


async def sign_in(db, email, background=None):
    account = await db.users.find_one_and_update(
        {"email": email},
        {"$setOnInsert": {"name": email.split("@")[0], "role": "commuter",
                          "is_active": 1, "created_at": datetime.now(timezone.utc),
                          "preferred_lang": "en", "reliability": 1.0}},
        upsert=True, return_document=ReturnDocument.AFTER,
    )
    if account.get("role") != "commuter" or not account.get("is_active", 1):
        raise HTTPException(403, "This sign-in option is for active commuters only.")
    return session_for(account, background, "google")


class GoogleLogin(BaseModel):
    credential: str = Field(min_length=1, max_length=8192)


@router.post("/commuter/google")
async def google(payload: GoogleLogin, db=Depends(get_db), background: BackgroundTasks = None):
    audience = options()["google"]
    if not audience:
        raise HTTPException(503, "Google sign-in is unavailable.")
    try:
        claims = await asyncio.to_thread(verify_oauth2_token, payload.credential, GoogleRequest(), audience)
    except (ValueError, GoogleAuthError):
        raise HTTPException(401, "Google sign-in failed. Please retry.")
    email = claims.get("email", "").lower()
    if not claims.get("sub") or claims.get("email_verified") is not True or not (
        email.endswith("@gmail.com") or claims.get("hd")
    ):
        raise HTTPException(403, "Use a verified Gmail or Google Workspace account.")
    return await sign_in(db, email, background)


class Address(BaseModel):
    email: EmailStr


class RegisterRequest(Address):
    name: str = Field(min_length=2, max_length=100, pattern=r"\S.*\S")
    password: str = Field(min_length=6, max_length=100)
    preferred_lang: Literal["en", "kn", "hi", "te"] = "en"
    code: str = Field(pattern=r"^[0-9]{6}$")


def digest(value):
    return hmac.digest(SECRET_KEY.encode(), ("commuter-otp:" + value).encode(), "sha256").hex()


async def quota(collection, key, limit, now, cooldown=0):
    try:
        await collection.update_one(
            {"_id": key, "count": {"$not": {"$gte": limit}},
             "$or": [{"last": {"$exists": False}}, {"last": {"$lte": now - timedelta(seconds=cooldown)}}]},
            {"$inc": {"count": 1}, "$set": {"last": now, "expires": now + timedelta(days=2)}},
            upsert=True,
        )
    except DuplicateKeyError:
        raise HTTPException(429, "Please wait a minute or try another sign-in method. Daily limits apply.")


@router.post("/commuter/send")
async def send(payload: Address, request: Request, db=Depends(get_db)):
    if not options()["otp"]:
        raise HTTPException(503, "Email codes are unavailable.")
    now = datetime.now(timezone.utc)
    email = payload.email.lower()
    key = digest("register:" + email)
    codes = db.commuter_codes
    await codes.create_index("expires", expireAfterSeconds=0)
    day = now.date().isoformat()
    await quota(codes, day + ":ip:" + digest(request.client.host), 30, now)
    await quota(codes, day + ":email:" + key, 5, now, 60)
    await quota(codes, day + ":total", 300, now)
    code = f"{secrets.randbelow(1000000):06d}"
    tag = digest(key + code)
    await codes.replace_one({"_id": key}, {"tag": tag, "tries": 0,
                            "expires": now + timedelta(minutes=5)}, upsert=True)
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            result = await client.post("https://api.brevo.com/v3/smtp/email",
                headers={"api-key": os.environ["BREVO_API_KEY"]},
                json={"sender": {"name": "DBARS", "email": os.environ["BREVO_SENDER_EMAIL"]},
                      "to": [{"email": email}], "subject": "Verify your DBARS registration",
                      "textContent": f"Your DBARS registration code is {code}. It expires in 5 minutes. Never share it."})
            result.raise_for_status()
    except httpx.HTTPError:
        await codes.delete_one({"_id": key, "tag": tag})
        raise HTTPException(503, "Could not send the code. Please try another sign-in method.")
    return {"sent": True}


@router.post("/register", status_code=201)
async def register(payload: RegisterRequest, db=Depends(get_db), background: BackgroundTasks = None):
    """Consume a registration code once, then create or verify a commuter."""
    if not options()["otp"]:
        raise HTTPException(503, "Email codes are unavailable.")
    email = payload.email.lower()
    key = digest("register:" + email)
    active = {"_id": key, "tries": {"$lt": 5}, "expires": {"$gt": datetime.now(timezone.utc)}}
    consumed = await db.commuter_codes.find_one_and_delete({**active, "tag": digest(key + payload.code)})
    if not consumed:
        await db.commuter_codes.update_one(active, {"$inc": {"tries": 1}})
        raise HTTPException(401, "Invalid or expired code. Request a new code if needed.")
    now = datetime.now(timezone.utc)
    existing = await db.users.find_one({"email": email})
    if existing:
        if existing.get("role") != "commuter" or not existing.get("is_active", 1):
            raise HTTPException(403, "This account cannot register as a commuter.")
        if existing.get("otp_verified_at"):
            raise HTTPException(409, "Email already verified. Sign in with your password.")
        previous = existing.get("password_hash")
        if previous and not await asyncio.to_thread(verify_password, payload.password, previous):
            raise HTTPException(409, "Use your existing password and request a fresh code.")
        # Preserve legacy account IDs, saved commutes and passwords. Accounts
        # created without a password can set their first one after verification.
        changes = {"otp_verified_at": now}
        if not previous:
            changes["password_hash"] = await asyncio.to_thread(hash_password, payload.password)
        account = await db.users.find_one_and_update(
            {"_id": existing["_id"], "email": email, "role": "commuter",
             "is_active": {"$ne": 0}, "password_hash": previous, "otp_verified_at": None},
            {"$set": changes}, return_document=ReturnDocument.AFTER,
        )
        if not account:
            raise HTTPException(409, "Account changed. Try signing in again.")
    else:
        account = {"email": email, "name": payload.name.strip(), "role": "commuter",
                   "password_hash": await asyncio.to_thread(hash_password, payload.password), "otp_verified_at": now,
                   "created_at": now, "preferred_lang": payload.preferred_lang,
                   "is_active": 1, "reliability": 1.0}
        try:
            account["_id"] = (await db.users.insert_one(account)).inserted_id
        except DuplicateKeyError:
            raise HTTPException(409, "Account already exists. Please sign in.")
    return session_for(account, background, "registration")
