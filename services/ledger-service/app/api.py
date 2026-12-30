from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.common.body_limit import BodyLimitMiddleware
from app.common.client_auth import ClientHashes
from app.common.correlation import CorrelationIdMiddleware
from app.common.database import Database
from app.common.errors import register_error_handlers
from app.health import health_routes
from app.journals.routes import journal_routes
from app.reports.routes import report_routes


def create_app(database: Database, clients: ClientHashes) -> FastAPI:
    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        database.open()
        try:
            yield
        finally:
            database.close()

    app = FastAPI(
        title="Ledger Service",
        version="1.0.0",
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    register_error_handlers(app)
    # The last one added runs first, so refused bodies also get a correlation ID.
    app.add_middleware(BodyLimitMiddleware)
    app.add_middleware(CorrelationIdMiddleware)
    app.include_router(health_routes(database))
    app.include_router(journal_routes(database, clients))
    app.include_router(report_routes(database, clients))
    return app
