import logging

from fastapi import APIRouter

from app.common.api_response import ApiResponse, ok
from app.common.database import Database
from app.common.errors import ApiError

logger = logging.getLogger(__name__)


def health_routes(database: Database) -> APIRouter:
    router = APIRouter(prefix="/health", include_in_schema=False)

    @router.get("/live")
    def live() -> ApiResponse[dict[str, str]]:
        return ok({"status": "live"})

    @router.get("/ready")
    def ready() -> ApiResponse[dict[str, str]]:
        try:
            with database.connection() as connection:
                connection.execute("SELECT 1")
        except Exception as error:
            logger.exception("Readiness check failed")
            raise ApiError(503, "NOT_READY", "The database is not reachable.") from error
        return ok({"status": "ready"})

    return router
