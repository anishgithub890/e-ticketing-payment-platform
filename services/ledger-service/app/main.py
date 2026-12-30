from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

import uvicorn
from fastapi import FastAPI
from psycopg_pool import ConnectionPool

from app.api import create_app
from app.config import load_settings
from app.logging_config import configure_logging

configure_logging()
settings = load_settings()
# check=... replaces connections that died while idle, for example after a database restart.
pool = ConnectionPool(
    str(settings.database_url),
    min_size=1,
    max_size=10,
    timeout=3,
    # Notices a lost network path. Slow queries are stopped by the login's statement_timeout.
    kwargs={"connect_timeout": 3, "tcp_user_timeout": 5000},
    open=False,
    check=ConnectionPool.check_connection,
)


def ping_database() -> None:
    with pool.connection() as connection:
        connection.execute("SELECT 1")


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    pool.open()
    yield
    pool.close()


app = create_app(ping_database, lifespan)

if __name__ == "__main__":
    # log_config=None keeps our JSON logging instead of uvicorn's own format.
    uvicorn.run(app, host="0.0.0.0", port=8080, log_config=None, access_log=False)  # noqa: S104
