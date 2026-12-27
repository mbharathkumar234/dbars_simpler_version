"""Serve the DBARS API and built React app from one HTTPS origin."""
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException as APIError
from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.staticfiles import StaticFiles

from app.core.config import settings
from app.main import SecurityHeadersMiddleware, app as api
from app.db.database import get_account_db


class ReactSite(StaticFiles):
    async def get_response(self, path, scope):
        try:
            return await super().get_response(path, scope)
        except HTTPException as exc:
            accepts_html = b"text/html" in dict(scope["headers"]).get(b"accept", b"")
            if exc.status_code != 404 or not accepts_html:
                raise
            return await super().get_response("index.html", scope)


app = FastAPI(lifespan=lambda _: api.router.lifespan_context(api), docs_url=None,
              redoc_url=None, openapi_url=None)


app.add_middleware(SecurityHeadersMiddleware, is_production=settings.is_production)
app.add_middleware(GZipMiddleware, minimum_size=1500, compresslevel=3)


@app.get("/ready")
async def ready():
    if not api.state.predictor.ready:
        raise APIError(503, "Route data is loading.")
    async for db in get_account_db():
        await db.command("ping")
    return {"status": "ready"}


app.mount("/dbars-api", api)
dist = Path(os.getenv("FRONTEND_DIST", str(Path(__file__).resolve().parents[1] / "frontend" / "dist")))
app.mount("/", ReactSite(directory=dist, html=True))
