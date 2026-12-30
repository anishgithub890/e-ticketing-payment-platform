import uvicorn

from app.api import create_app
from app.common.client_auth import PAYMENT_SERVICE, TICKET_SERVICE
from app.common.database import create_pool
from app.common.logging_config import configure_logging
from app.config import load_settings

configure_logging()
settings = load_settings()
app = create_app(
    create_pool(str(settings.database_url)),
    {
        PAYMENT_SERVICE: bytes.fromhex(settings.payment_client_secret_sha256),
        TICKET_SERVICE: bytes.fromhex(settings.ticket_client_secret_sha256),
    },
)

if __name__ == "__main__":
    # log_config=None keeps our JSON logging instead of uvicorn's own format.
    # In a container the service must listen on all addresses, or no other container reaches it.
    # Network rules decide who may connect, and the service is never published.
    uvicorn.run(app, host="0.0.0.0", port=8080, log_config=None, access_log=False)  # noqa: S104  # NOSONAR
