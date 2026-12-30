import logging

import psycopg
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.common.api_response import ApiResponse, ErrorBody, ErrorMeta
from app.common.correlation import correlation_id

logger = logging.getLogger(__name__)


class ApiError(Exception):
    """An expected failure. Its message is written for the caller."""

    def __init__(
        self, status_code: int, code: str, message: str, details: list[str] | None = None
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.details = details or []


def error_response(error: ApiError) -> JSONResponse:
    body = ApiResponse[None, ErrorMeta](
        success=False,
        error=ErrorBody(code=error.code, message=error.message, details=error.details),
        meta=ErrorMeta(correlation_id=correlation_id.get()),
    )
    return JSONResponse(body.model_dump(by_alias=True), status_code=error.status_code)


def register_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    def refused(_: Request, error: ApiError) -> JSONResponse:
        logger.info("Request refused with %s", error.code)
        return error_response(error)

    @app.exception_handler(RequestValidationError)
    def malformed(_: Request, error: RequestValidationError) -> JSONResponse:
        # Only field names are returned. The values stay out of answers and logs.
        fields = {".".join(str(part) for part in issue["loc"][1:]) for issue in error.errors()}
        details = [f"Check {field}." if field else "Check the request." for field in sorted(fields)]
        return refused(_, ApiError(400, "INVALID_REQUEST", "The request is not valid.", details))

    @app.exception_handler(HTTPException)
    def http_error(_: Request, error: HTTPException) -> JSONResponse:
        if error.status_code == 404:
            return refused(_, ApiError(404, "NOT_FOUND", "This address does not exist."))
        return refused(_, ApiError(error.status_code, "INVALID_REQUEST", "Not a valid request."))

    @app.exception_handler(psycopg.OperationalError)
    def database_unavailable(_: Request, error: psycopg.OperationalError) -> JSONResponse:
        logger.error("The database is not available", exc_info=error)
        return error_response(
            ApiError(503, "SERVICE_BUSY", "The service is busy. Please try again.")
        )

    @app.exception_handler(Exception)
    def unexpected(_: Request, error: Exception) -> JSONResponse:
        logger.error("Unexpected error", exc_info=error)
        return error_response(ApiError(500, "INTERNAL_ERROR", "Something went wrong."))
