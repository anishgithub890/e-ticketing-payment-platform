import hashlib
import hmac
from collections.abc import Callable, Mapping
from typing import Annotated

from fastapi import Security
from fastapi.security import APIKeyHeader

from app.common.errors import ApiError

PAYMENT_SERVICE = "payment-service"
TICKET_SERVICE = "ticket-service"

client_id_header = APIKeyHeader(name="X-Client-Id", scheme_name="clientId", auto_error=False)
client_secret_header = APIKeyHeader(
    name="X-Client-Secret", scheme_name="clientSecret", auto_error=False
)

type ClientHashes = Mapping[str, bytes]


def require_client(hashes: ClientHashes, allowed: str) -> Callable[..., None]:
    """Each service has its own secret and may use only its own routes.

    This service knows just the SHA-256 hashes of the secrets.
    """

    def check(
        client_id: Annotated[str | None, Security(client_id_header)],
        secret: Annotated[str | None, Security(client_secret_header)],
    ) -> None:
        expected = hashes.get(client_id or "")
        actual = hashlib.sha256((secret or "").encode()).digest()
        if expected is None or not hmac.compare_digest(actual, expected):
            raise ApiError(401, "INVALID_CLIENT", "Valid service credentials are required.")
        if client_id != allowed:
            raise ApiError(403, "NOT_ALLOWED", "This service may not use this address.")

    return check
