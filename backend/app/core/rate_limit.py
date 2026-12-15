from __future__ import annotations

import time
from ipaddress import ip_address
from collections import defaultdict, deque
from typing import Awaitable, Callable

from starlette.requests import Request
from starlette.responses import JSONResponse, Response


# Machine-to-machine endpoints a fleet system drives, not a person.
# A real AVL feed pushes far harder than any human browsing the app, and the
# per-IP budget here would throttle it into uselessness -- vehicle positions
# would arrive in bursts and then stop, which looks exactly like a broken feed.
# Exempt from the budget, not from authentication: /avl/ingest requires a
# shared secret in X-AVL-Key and rejects everything without it.
EXEMPT_PATH_PREFIXES = ("/avl/ingest",)
AUTH_STRICT_PATHS = (
    "/directions",
    "/auth/login",
    "/auth/password-reset",
    "/auth/password-reset/send",
    "/auth/register",
    "/auth/commuter/send",
    "/auth/commuter/google",
    "/auth/refresh",
)


def get_client_ip(request: Request, trust_proxy_headers: bool = False) -> str:
    """Enable only behind an ingress that appends the verified peer address."""
    if trust_proxy_headers:
        chain = request.headers.getlist("x-forwarded-for")
        if chain:
            try:
                return str(ip_address(chain[-1].rsplit(",", 1)[-1].strip()))
            except ValueError:
                pass
    return request.client.host if request.client else "anonymous"


class RateLimitMiddleware:
    def __init__(
        self,
        app,
        max_requests_per_minute: int = 120,
        trust_proxy_headers: bool = False,
        auth_max_requests_per_minute: int = 20,
        max_body_bytes: int = 1024 * 1024,
    ) -> None:
        self.app = app
        self.max_requests = max_requests_per_minute
        self.auth_max_requests = auth_max_requests_per_minute
        self.max_body_bytes = max_body_bytes
        self.trust_proxy_headers = trust_proxy_headers
        self.window_seconds = 60
        self.requests: dict[str, deque[float]] = defaultdict(deque)
        self.auth_requests: dict[str, deque[float]] = defaultdict(deque)

    def _check_bucket(self, store: dict[str, deque[float]], key: str, limit: int, now: float) -> bool:
        if len(store) >= 8192 and key not in store:
            stale = [k for k, deq in store.items() if not deq or deq[-1] <= now - self.window_seconds]
            for k in stale:
                del store[k]
            if len(store) >= 8192:
                return False
        bucket = store[key]
        while bucket and bucket[0] <= now - self.window_seconds:
            bucket.popleft()
        if len(bucket) >= limit:
            return False
        bucket.append(now)
        return True

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        # Skip rate limiting for CORS preflight requests
        if scope["method"] == "OPTIONS":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "").removeprefix(scope.get("root_path", "")).rstrip("/")
        request = Request(scope, receive)
        length = request.headers.get("content-length", "0")
        if not length.isdecimal() or len(length) > 20:
            await JSONResponse({"detail": "Invalid Content-Length header."}, 400)(scope, receive, send)
            return
        if int(length) > self.max_body_bytes:
            await JSONResponse({"detail": "Request payload too large."}, 413)(scope, receive, send)
            return

        client = get_client_ip(request, self.trust_proxy_headers)
        now = time.monotonic()

        if path in AUTH_STRICT_PATHS and not self._check_bucket(
            self.auth_requests, f"{client}:{path}", self.auth_max_requests, now
        ):
            response = JSONResponse(
                {"detail": "Too many requests. Please retry in a minute."},
                status_code=429,
                headers={"Retry-After": str(self.window_seconds)},
            )
            await response(scope, receive, send)
            return

        if path not in EXEMPT_PATH_PREFIXES and not self._check_bucket(self.requests, client, self.max_requests, now):
            response = JSONResponse(
                {"detail": "Rate limit exceeded. Please retry in a moment."},
                status_code=429,
                headers={"Retry-After": str(self.window_seconds)},
            )
            await response(scope, receive, send)
            return

        # Limit actual bytes before parsing, including chunked forms and JSON.
        if scope["method"] in {"POST", "PUT", "PATCH", "DELETE"}:
            body = bytearray()
            async for chunk in request.stream():
                if len(body) + len(chunk) > self.max_body_bytes:
                    await JSONResponse({"detail": "Request payload too large."}, 413)(scope, receive, send)
                    return
                body.extend(chunk)
            original_receive = receive
            pending = True

            async def replay():
                nonlocal pending
                if not pending:
                    return await original_receive()
                pending = False
                return {"type": "http.request", "body": bytes(body), "more_body": False}

            receive = replay
        await self.app(scope, receive, send)
