from starlette.datastructures import Headers
from starlette.types import ASGIApp, Receive, Scope, Send

from app.common.errors import ApiError, error_response

MAX_BODY_BYTES = 16 * 1024


class BodyLimitMiddleware:
    """Refuses large bodies before reading them. A body of undeclared length is refused as well."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http":
            headers = Headers(scope=scope)
            length = headers.get("content-length", "0")
            is_too_large = not length.isdecimal() or int(length) > MAX_BODY_BYTES
            if is_too_large or "transfer-encoding" in headers:
                error = ApiError(413, "INVALID_REQUEST", "The request is too large.")
                await error_response(error)(scope, receive, send)
                return
        await self.app(scope, receive, send)
