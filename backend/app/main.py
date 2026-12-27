from __future__ import annotations

import asyncio
import logging

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router as predict_router
from app.api.votes import OutsideVotingRange, router as votes_router
from app.api.admin import router as admin_router
from app.api.tracking import router as tracking_router, avl_router
from app.api.metro import router as metro_router
from app.api.crowding import router as crowding_router
from app.api.alerts import router as alerts_router
from app.api.gtfs import router as gtfs_router, realtime_router as gtfs_realtime_router
from app.api.sms import router as sms_router
from app.api.safety import router as safety_router
from app.api.activity import router as activity_router
from app.auth.routes import router as auth_router
from app.auth.commuter import router as commuter_auth
from app.core.config import settings
from app.core.rate_limit import RateLimitMiddleware
from app.db.database import db_available, init_db
from app.ml.predictor import BMTCBusPredictor


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
# HTTPX logs complete request URLs, including third-party query credentials.
logging.getLogger("httpx").setLevel(logging.WARNING)
logger = logging.getLogger("bmtc-predictor")


from contextlib import asynccontextmanager

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Verify dataset files exist
    for name, path in [
        ("dataset_path", settings.dataset_path),
        ("stop_coordinates_path", settings.stop_coordinates_path),
        ("metro_dataset_path", settings.metro_dataset_path),
    ]:
        if not path.exists():
            logger.error("Required dataset file missing: %s (%s)", name, path)
            raise FileNotFoundError(f"Dataset file '{name}' not found at {path}")

    logger.info("Training BMTC predictor from %s", settings.dataset_path)
    # Low-memory deployments gate non-account requests on their remaining indexes.
    started = asyncio.get_running_loop().time()
    await asyncio.gather(asyncio.to_thread(app.state.predictor.train), init_db(defer_indexes=settings.low_memory_host))
    logger.info("Route and database startup took %.2fs", asyncio.get_running_loop().time() - started)
    logger.info("Predictor is locked and loaded with %s routes", app.state.predictor.profile.get("rows", 0))

    async def _warm_blocking_plan() -> None:
        from app.services.blocking_service import blocking_plan_service
        try:
            plan = await blocking_plan_service.get_plan()
            logger.info(
                "Blocking plan ready: %s buses scheduled, %s interlined across %s depots",
                plan["network"]["buses_scheduled"],
                plan["network"]["buses_interlined"],
                len(plan["depots"]),
            )
        except Exception:
            logger.exception("Could not precompute the blocking plan; it will be built on first request")

        try:
            from app.services.crew_service import crew_plan_service
            crew = await crew_plan_service.get_plan()
            logger.info(
                "Crew plan ready: %s duties at a crew-to-bus ratio of %s",
                crew["network"].get("duties"),
                crew["network"].get("crew_to_bus_ratio"),
            )
        except Exception:
            logger.exception("Could not precompute the crew plan; it will be built on first request")

    # Held in app.state, not a local: asyncio keeps only a weak reference to
    # running tasks, so a task with no strong reference can be garbage
    # collected mid-flight and silently never finish.
    if not settings.low_memory_host:
        app.state.blocking_warm_task = asyncio.create_task(_warm_blocking_plan())

    # Same treatment for the GTFS feed: ~11s to build, and whoever requests
    # GET /gtfs/static.zip first would otherwise wait the whole time. Adopts a
    # feed a previous run left on disk instead of rebuilding it.
    async def _warm_gtfs_feed() -> None:
        from app.services.gtfs_service import gtfs_feed_service
        try:
            report = await gtfs_feed_service.ensure_built()
            logger.info(
                "GTFS feed ready: version %s, %s routes, %s trips, %s stop_times",
                report.feed_version, report.routes, report.trips, report.stop_times,
            )
        except Exception:
            logger.exception("Could not prebuild the GTFS feed; it will be built on first request")

    if settings.gtfs_build_on_startup:
        app.state.gtfs_warm_task = asyncio.create_task(_warm_gtfs_feed())

    # Vehicle positions. Which adapter this starts is TRACKING_FEED; the
    # default is still the simulator, and it still declares itself simulated.
    from app.tracking.ingest import vehicle_ingest
    await vehicle_ingest.start(predictor=app.state.predictor)

    if db_available():
        logger.info("MongoDB connection established and database initialized")
        await _seed_default_admin()
    else:
        logger.warning(
            "Starting without MongoDB: account, voting, and admin/depot "
            "features are unavailable until it is reachable. Route prediction is unaffected."
        )
    try:
        yield
    finally:
        from app.tracking.ingest import vehicle_ingest
        await vehicle_ingest.stop()
        for task_name in ("blocking_warm_task", "gtfs_warm_task"):
            warm_task = getattr(app.state, task_name, None)
            if warm_task and not warm_task.done():
                warm_task.cancel()
        from app.db.database import close_db
        await close_db()


class SecurityHeadersMiddleware:
    """Attach baseline OWASP security headers to every HTTP response."""

    def __init__(self, app, *, is_production: bool = False) -> None:
        self.app = app
        self.is_production = is_production

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        path = scope.get("path", "").removeprefix(scope.get("root_path", ""))

        async def send_with_headers(message) -> None:
            if message["type"] == "http.response.start":
                headers = dict(message.get("headers", []))
                extra: list[tuple[bytes, bytes]] = []
                defaults = [
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"DENY"),
                    (b"content-security-policy", b"base-uri 'self'; object-src 'none'; frame-ancestors 'none'"),
                    (b"referrer-policy", b"strict-origin-when-cross-origin"),
                    (b"permissions-policy", b"geolocation=(self), microphone=(self), camera=()"),
                    (b"cross-origin-opener-policy", b"same-origin-allow-popups"),
                ]
                if self.is_production:
                    defaults.append((b"strict-transport-security", b"max-age=31536000; includeSubDomains"))
                if (path.startswith(("/auth/", "/admin/", "/votes", "/safety/")) or b"authorization" in dict(scope["headers"])) and b"cache-control" not in headers:
                    defaults.append((b"cache-control", b"no-store"))
                for name, value in defaults:
                    if name not in headers:
                        extra.append((name, value))
                if extra:
                    message["headers"] = list(message.get("headers", [])) + extra
            await send(message)

        await self.app(scope, receive, send_with_headers)


def create_app() -> FastAPI:
    if settings.is_production:
        if len(settings.jwt_secret_key.strip()) < 32:
            raise RuntimeError("Production requires a strong JWT_SECRET_KEY of at least 32 characters.")
        if not settings.cors_origins or any(not origin.startswith("https://") or "*" in origin for origin in settings.cors_origins):
            raise RuntimeError("Set CORS_ORIGINS to explicit production HTTPS origins.")
    app = FastAPI(
        title=settings.app_name,
        version=settings.app_version,
        description="DBARS API — Demand Based Bus Allocation & Routing System. Powering bus route predictions, commuter voting, demand-driven bus allocation, and live tracking.",
        lifespan=lifespan,
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
        openapi_url=None if settings.is_production else "/openapi.json",
    )

    from fastapi.exceptions import RequestValidationError

    @app.exception_handler(OutsideVotingRange)
    async def outside_voting_range(request: Request, exc: OutsideVotingRange):
        return JSONResponse(status_code=422, headers={"Cache-Control": "no-store"},
                            content={"detail": exc.detail, "nearby_stops": exc.nearby_stops})

    @app.exception_handler(RequestValidationError)
    async def invalid_input(request: Request, exc: RequestValidationError):
        errors = [{"loc": e["loc"], "type": e["type"], "msg": e["msg"]} for e in exc.errors()]
        return JSONResponse(status_code=422, content={"detail": errors})

    @app.exception_handler(Exception)
    async def _unhandled_exception_handler(request: Request, exc: Exception):
        logger.error("Unhandled %s on %s", type(exc).__name__, request.method)
        return JSONResponse(status_code=500, content={"detail": "Internal server error."})

    # Register RateLimitMiddleware before CORSMiddleware so rate-limit responses have CORS headers
    app.add_middleware(
        RateLimitMiddleware,
        max_requests_per_minute=settings.rate_limit_per_minute,
        trust_proxy_headers=settings.trust_proxy_headers,
        auth_max_requests_per_minute=settings.auth_rate_limit_per_minute,
        max_body_bytes=settings.max_request_body_bytes,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins) if settings.is_production else [
            *settings.cors_origins, "https://dbars-bengaluru.onrender.com"
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-AVL-Key", "X-Twilio-Signature"],
    )
    app.add_middleware(SecurityHeadersMiddleware, is_production=settings.is_production)
    app.state.predictor = BMTCBusPredictor(settings.dataset_path, settings.artifact_dir)

    # Register all routers
    app.include_router(predict_router)
    app.include_router(auth_router)
    app.include_router(activity_router)
    app.include_router(commuter_auth)
    app.include_router(votes_router)
    app.include_router(admin_router)
    app.include_router(tracking_router)
    app.include_router(metro_router)
    app.include_router(crowding_router)
    app.include_router(alerts_router)
    app.include_router(sms_router)
    app.include_router(safety_router)
    app.include_router(gtfs_router)
    app.include_router(gtfs_realtime_router)
    app.include_router(avl_router)

    return app


async def _seed_default_admin() -> None:
    """Bootstrap a default admin and depot account if explicitly enabled."""
    import os
    if os.getenv("SEED_DEFAULT_ADMIN", "false").strip().lower() != "true":
        return

    admin_password = os.getenv("DEFAULT_ADMIN_PASSWORD", "admin123")
    depot_password = os.getenv("DEFAULT_DEPOT_PASSWORD", "depot123")
    env_name = os.getenv("ENV", os.getenv("APP_ENV", "development")).lower()
    if env_name == "production" and (admin_password == "admin123" or depot_password == "depot123"):
        raise ValueError("Cannot seed default admin or depot account with default passwords in production!")

    from app.auth.auth import hash_password
    from app.db.database import get_db
    from datetime import datetime, timezone

    async for db in get_db():
        existing_admins = await db.users.count_documents({"role": "admin"})
        if existing_admins == 0:
            await db.users.insert_many([
                {
                    "email": "admin@bmtc.gov.in",
                    "name": "BMTC Admin",
                    "password_hash": hash_password(admin_password),
                    "role": "admin",
                    "preferred_lang": "en",
                    "reliability": 1.0,
                    "is_active": 1,
                    "created_at": datetime.now(timezone.utc)
                },
                {
                    "email": "depot@bmtc.gov.in",
                    "name": "Depot Manager",
                    "password_hash": hash_password(depot_password),
                    "role": "depot_manager",
                    "preferred_lang": "en",
                    "reliability": 1.0,
                    "is_active": 1,
                    "created_at": datetime.now(timezone.utc)
                }
            ])
            logger.info("Created fallback admin accounts (admin@bmtc.gov.in, depot@bmtc.gov.in)")


app = create_app()