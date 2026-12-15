
from __future__ import annotations
 
import hashlib
import hmac
import json
import logging
import secrets
import time
from base64 import urlsafe_b64decode, urlsafe_b64encode
from enum import Enum
from functools import wraps
from typing import Any
 
from fastapi import Depends, HTTPException, Request, status
 
from app.core.config import settings
 
logger = logging.getLogger("bmtc.auth")
 
# ── Secret key ──
#
# Previously this was a fixed literal committed to source control:
# SECRET_KEY = "bmtc-predictor-secret-change-in-production-2024"
#
# Anyone who has ever seen this codebase -- this zip, a public repo, a
# code review, a fork -- already knows that exact string. With it, they
# can forge a validly-signed JWT for ANY user, including admin and
# depot_manager roles, without ever needing a password. A secret that's
# readable in source control is not a secret.
#
# Now: read JWT_SECRET_KEY from the environment (via .env / Settings --
# the same mechanism already used for GOOGLE_MAPS_API_KEY and every other
# secret-shaped value in this project; see app/core/config.py). If it
# isn't set, generate a random, process-local secret instead of falling
# back to another fixed value -- that keeps a plain local run working out
# of the box, while guaranteeing no fixed, guessable secret is ever baked
# into the code or version control again. The trade-off is that tokens
# issued before a restart stop validating after one, and that a
# multi-worker deployment without JWT_SECRET_KEY set would have each
# worker signing with a different secret; that's the correct, safe
# failure mode for an unconfigured environment, and it's exactly why a
# clear warning is logged below rather than letting this pass silently.
if settings.jwt_secret_key:
    SECRET_KEY = settings.jwt_secret_key
else:
    SECRET_KEY = secrets.token_hex(32)
    logger.warning(
        "JWT_SECRET_KEY is not set. Generated a random, process-local secret instead "
        "of using a fixed one: every issued token will stop validating on the next "
        "restart, and tokens signed by one worker process will be rejected by "
        "another. Set JWT_SECRET_KEY in your environment or .env file before "
        "deploying, or before running with more than one worker."
    )
 

ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_SECONDS = settings.access_token_expire_seconds
REFRESH_TOKEN_EXPIRE_SECONDS = 60 * 60 * 24 * 7  # 7 days
PBKDF2_ITERATIONS = 600_000
LEGACY_PBKDF2_ITERATIONS = 100_000

TOKEN_TYPE_ACCESS = "access"
TOKEN_TYPE_REFRESH = "refresh"
 
 
class UserRole(str, Enum):
    COMMUTER = "commuter"
    ADMIN = "admin"
    DEPOT_MANAGER = "depot_manager"
    CONDUCTOR = "conductor"
    DRIVER = "driver"
 
 
# ── Password hashing (bcrypt-compatible using hashlib for zero extra deps) ──
 
def hash_password(password: str) -> str:
    """Hash a password using PBKDF2-SHA256 with 600,000 iterations (OWASP ASVS)."""
    import os
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, PBKDF2_ITERATIONS)
    return f"pbkdf2_sha256${PBKDF2_ITERATIONS}${salt.hex()}${dk.hex()}"


def needs_rehash(password_hash: str) -> bool:
    """Return True if a stored hash uses legacy iteration count or format."""
    return not password_hash.startswith(f"pbkdf2_sha256${PBKDF2_ITERATIONS}$")
 
 
def verify_password(password: str, password_hash: str) -> bool:
    """Verify a password against PBKDF2-SHA256 (current or legacy format)."""
    try:
        if password_hash.startswith("pbkdf2_sha256$"):
            _, iter_str, salt_hex, dk_hex = password_hash.split("$", 3)
            iterations = int(iter_str)
            if iterations < LEGACY_PBKDF2_ITERATIONS:
                return False
            salt = bytes.fromhex(salt_hex)
            dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, iterations)
            return hmac.compare_digest(dk.hex(), dk_hex)
        salt_hex, dk_hex = password_hash.split(":", 1)
        salt = bytes.fromhex(salt_hex)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, LEGACY_PBKDF2_ITERATIONS)
        return hmac.compare_digest(dk.hex(), dk_hex)
    except Exception:
        return False
 
 
# ── JWT implementation (pure stdlib, no PyJWT needed) ──
 
def _b64_encode(data: bytes) -> str:
    return urlsafe_b64encode(data).rstrip(b"=").decode()
 
 
def _b64_decode(data: str) -> bytes:
    padding = 4 - len(data) % 4
    return urlsafe_b64decode(data + "=" * padding)
 
 
def _sign(payload: str, secret: str) -> str:
    return _b64_encode(
        hmac.new(secret.encode(), payload.encode(), hashlib.sha256).digest()
    )
 
 
def create_token(
    data: dict[str, Any],
    expires_seconds: int = ACCESS_TOKEN_EXPIRE_SECONDS,
    secret: str | None = None,
) -> str:
    """Create a JWT token, signed with SECRET_KEY unless `secret` overrides it."""
    header = _b64_encode(json.dumps({"alg": ALGORITHM, "typ": "JWT"}).encode())
    payload_data = {**data, "exp": int(time.time()) + expires_seconds, "iat": int(time.time())}
    payload = _b64_encode(json.dumps(payload_data).encode())
    signature = _sign(f"{header}.{payload}", secret or SECRET_KEY)
    return f"{header}.{payload}.{signature}"


def decode_token(token: str, secret: str | None = None) -> dict[str, Any]:
    """Decode and verify a JWT token. Raises HTTPException on failure."""
    try:
        parts = token.split(".")
        if len(parts) != 3:
            raise ValueError("Invalid token format")
        header_b64, payload_b64, signature = parts
        header = json.loads(_b64_decode(header_b64))
        if header.get("alg") != ALGORITHM or header.get("typ") != "JWT":
            raise ValueError("Unsupported token header")
        expected_sig = _sign(f"{header_b64}.{payload_b64}", secret or SECRET_KEY)
        if not hmac.compare_digest(signature, expected_sig):
            raise ValueError("Invalid signature")
        payload = json.loads(_b64_decode(payload_b64))
        if payload.get("exp", 0) < time.time():
            raise ValueError("Token expired")
        return payload
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
 
 
def create_access_token(
    user_id: str | int, email: str, role: str, name: str, token_version: int = 0
) -> str:
    return create_token({
        "sub": str(user_id),
        "email": email,
        "role": role,
        "name": name,
        "ver": token_version,
        "type": TOKEN_TYPE_ACCESS,
    })


def create_refresh_token(user_id: str | int, token_version: int = 0) -> str:
    return create_token(
        {"sub": str(user_id), "ver": token_version, "type": TOKEN_TYPE_REFRESH},
        REFRESH_TOKEN_EXPIRE_SECONDS,
    )
 
 
# ── FastAPI dependencies ──
 
async def get_current_user(request: Request) -> dict[str, Any]:
    """Extract and validate the current user from the Authorization header."""
    auth_header = request.headers.get("Authorization", "")
    if not auth_header.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authorization header",
            headers={"WWW-Authenticate": "Bearer"},
        )
    token = auth_header[7:]
    payload = decode_token(token)
    if payload.get("type", TOKEN_TYPE_ACCESS) != TOKEN_TYPE_ACCESS:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This token cannot be used for access.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    # Access and refresh tokens issued before a password reset are invalid.
    from bson import ObjectId
    from app.db.database import get_db
    uid = payload.get("sub")
    if not uid or not ObjectId.is_valid(uid):
        raise HTTPException(401, "Invalid account.")
    async for db in get_db():
        account = await db.users.find_one({"_id": ObjectId(uid)}, {"token_version": 1, "is_active": 1, "role": 1})
        if not account or not account.get("is_active", 1) or account.get("token_version", 0) != payload.get("ver", 0):
            raise HTTPException(401, "Session expired. Sign in again.")
        if account.get("role") != payload.get("role"):
            raise HTTPException(401, "Account role changed. Sign in again.")
        return payload
    raise HTTPException(503, "Account service unavailable.")


def require_role(*roles: UserRole):
    """Dependency that checks the user has one of the specified roles."""
    async def role_checker(user: dict = Depends(get_current_user)) -> dict:
        user_role = user.get("role", "")
        if user_role not in [r.value for r in roles]:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Access denied. Required role: {', '.join(r.value for r in roles)}",
            )
        return user
    return role_checker
 
