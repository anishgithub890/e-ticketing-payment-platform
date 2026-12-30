import hashlib
import time
from collections.abc import Iterator
from pathlib import Path

import psycopg
import pytest
from fastapi.testclient import TestClient
from testcontainers.community.postgres import PostgresContainer

from app.api import create_app
from app.common.client_auth import PAYMENT_SERVICE, TICKET_SERVICE
from app.common.database import create_pool
from tests.support import PAYMENT_SECRET, TICKET_SECRET, Ledger, change_history

ROOT = Path(__file__).parents[3]
PASSWORD = "test-password"  # noqa: S105
START_TIMEOUT_SECONDS = 60


@pytest.fixture(scope="session")
def database_urls() -> Iterator[dict[str, str]]:
    """A real PostgreSQL, prepared by the same init script and migrations as everywhere else."""
    container = PostgresContainer(
        "postgres:18.7-alpine", username="postgres", password=PASSWORD, dbname="postgres"
    )
    for name in ("TICKET", "PAYMENT", "LEDGER"):
        container.with_env(f"{name}_OWNER_PASSWORD", PASSWORD)
        container.with_env(f"{name}_APP_PASSWORD", PASSWORD)
    init_script = str(ROOT / "deploy/k8s/database/init.sh")
    container.with_volume_mapping(init_script, "/docker-entrypoint-initdb.d/init.sh", "ro")
    with container:
        address = f"{container.get_container_host_ip()}:{container.get_exposed_port(5432)}"
        urls = {
            login: f"postgresql://ledger_{login}:{PASSWORD}@{address}/ledger_db"
            for login in ("owner", "app")
        }
        migrate(urls["owner"])
        yield urls


def migrate(owner_url: str) -> None:
    with connect_when_ready(owner_url) as connection:
        for file in sorted((ROOT / "services/ledger-service/db/migrations").glob("*.sql")):
            up = file.read_text().split("-- migrate:down")[0]
            connection.execute(up.encode())


def connect_when_ready(url: str) -> psycopg.Connection:
    deadline = time.monotonic() + START_TIMEOUT_SECONDS
    while True:
        try:
            return psycopg.connect(url, connect_timeout=2)
        except psycopg.OperationalError:
            if time.monotonic() > deadline:
                raise
            time.sleep(0.2)


@pytest.fixture
def owner(database_urls: dict[str, str]) -> Iterator[psycopg.Connection]:
    """The owner login, on an empty ledger. It may do what the service must not."""
    with psycopg.connect(database_urls["owner"], autocommit=True) as connection:
        change_history(connection, "TRUNCATE ledger_entries, journal_entries")
        yield connection


@pytest.fixture
def app_login(
    database_urls: dict[str, str], owner: psycopg.Connection
) -> Iterator[psycopg.Connection]:
    with psycopg.connect(database_urls["app"], autocommit=True) as connection:
        yield connection


@pytest.fixture
def ledger(database_urls: dict[str, str], owner: psycopg.Connection) -> Iterator[Ledger]:
    secrets = {PAYMENT_SERVICE: PAYMENT_SECRET, TICKET_SERVICE: TICKET_SECRET}
    hashes = {name: hashlib.sha256(value.encode()).digest() for name, value in secrets.items()}
    app = create_app(create_pool(database_urls["app"]), hashes)
    with TestClient(app, raise_server_exceptions=False) as client:
        yield Ledger(client)
