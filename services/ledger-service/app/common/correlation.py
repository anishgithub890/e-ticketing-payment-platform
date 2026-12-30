import re
from contextvars import ContextVar
from uuid import uuid4

from starlette.datastructures import Headers, MutableHeaders
from starlette.types import ASGIApp, Message, Receive, Scope, Send

HEADER = "X-Correlation-Id"
SAFE_ID = re.compile(r"[A-Za-z0-9-]{1,64}")

correlation_id: ContextVar[str] = ContextVar("correlation_id", default="")


class CorrelationIdMiddleware:
    """Gives each request an ID that follows it through the logs of all services."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        received = Headers(scope=scope).get(HEADER, "")
        # Only a safe format is accepted, because the value is written to logs.
        current = received if SAFE_ID.fullmatch(received) else str(uuid4())
        correlation_id.set(current)

        async def send_with_id(message: Message) -> None:
            if message["type"] == "http.response.start":
                MutableHeaders(scope=message)[HEADER] = current
            await send(message)

        await self.app(scope, receive, send_with_id)
