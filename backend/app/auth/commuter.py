"""Optional commuter-only authentication. No provider calls during startup."""
import asyncio
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import APIRouter, Depends, HTTPException, Request
from google.auth.exceptions import GoogleAuthError
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2.id_token import verify_oauth2_token
from pydantic import BaseModel, EmailStr, Field
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.auth.auth import SECRET_KEY
from app.auth.routes import session_for
from app.db.database import get_db

router = APIRouter(prefix="/auth/commuter", tags=["auth"])


@router.get("/options")
def options():
    return {"google": os.getenv("GOOGLE_CLIENT_ID", "").strip(),
            "otp": bool(os.getenv("BREVO_API_KEY") and os.getenv("BREVO_SENDER_EMAIL"))}


async def sign_in(db, email):
    account = await db.users.find_one_and_update(
        {"email": email},
        {"$setOnInsert": {"name": email.split("@")[0], "role": "commuter",
                          "is_active": 1, "created_at": datetime.now(timezone.utc),
                          "preferred_lang": "en", "reliability": 1.0}},
        upsert=True, return_document=ReturnDocument.AFTER,
    )
    if account.get("role") != "commuter" or not account.get("is_active", 1):
        raise HTTPException(403, "This sign-in option is for active commuters only.")
    return session_for(account)


class GoogleLogin(BaseModel):
    credential: str = Field(min_length=1, max_length=8192)


@router.post("/google")
async def google(payload: GoogleLogin, db=Depends(get_db)):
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
    return await sign_in(db, email)


class Address(BaseModel):
    email: EmailStr


class Verification(Address):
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


@router.post("/send")
async def send(payload: Address, request: Request, db=Depends(get_db)):
    if not options()["otp"]:
        raise HTTPException(503, "Email codes are unavailable.")
    now = datetime.now(timezone.utc)
    email = payload.email.lower()
    key = digest(email)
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
                      "to": [{"email": email}], "subject": "Your DBARS sign-in code",
                      "textContent": f"Your DBARS code is {code}. It expires in 5 minutes. Never share it."})
            result.raise_for_status()
    except httpx.HTTPError:
        await codes.delete_one({"_id": key, "tag": tag})
        raise HTTPException(503, "Could not send the code. Please try another sign-in method.")
    return {"sent": True}


@router.post("/verify")
async def verify(payload: Verification, db=Depends(get_db)):
    if not options()["otp"]:
        raise HTTPException(503, "Email codes are unavailable.")
    email = payload.email.lower()
    key = digest(email)
    active = {"_id": key, "tries": {"$lt": 5}, "expires": {"$gt": datetime.now(timezone.utc)}}
    consumed = await db.commuter_codes.find_one_and_delete({**active, "tag": digest(key + payload.code)})
    if not consumed:
        await db.commuter_codes.update_one(active, {"$inc": {"tries": 1}})
        raise HTTPException(401, "Invalid or expired code. Request a new code if needed.")
    return await sign_in(db, email)
