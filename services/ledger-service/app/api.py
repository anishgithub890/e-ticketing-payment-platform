import logging
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager

from fastapi import FastAPI
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.api_response import ApiResponse, fail, ok

logger = logging.getLogger(__name__)

type Lifespan = Callable[[FastAPI], AbstractAsyncContextManager[None]]


class HealthStatus(BaseModel):
    status: str


def create_app(ping_database: Callable[[], None], lifespan: Lifespan | None = None) -> FastAPI:
    """Build the API. ping_database raises when the service's own database does not answer."""
    app = FastAPI(title="Ledger Service", docs_url=None, redoc_url=None, lifespan=lifespan)

    @app.get("/health/live")
    def live() -> ApiResponse[HealthStatus]:
        return ok(HealthStatus(status="live"))

    @app.get("/health/ready", response_model=ApiResponse[HealthStatus])
    def ready() -> ApiResponse[HealthStatus] | JSONResponse:
        try:
            ping_database()
        except Exception:
            logger.exception("Readiness check failed")
            body = fail("NOT_READY", "The database is not reachable.")
            return JSONResponse(body.model_dump(), status_code=503)
        return ok(HealthStatus(status="ready"))

    return app
