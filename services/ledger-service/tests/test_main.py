import runpy
from typing import Any

import pytest
import uvicorn
from fastapi.testclient import TestClient

from app.common import logging_config

ENVIRONMENT = {
    "DATABASE_URL": "postgres://u:p@db:5432/ledger_db",
    "PAYMENT_CLIENT_SECRET_SHA256": "a" * 64,
    "TICKET_CLIENT_SECRET_SHA256": "b" * 64,
}


@pytest.fixture(autouse=True)
def environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in ENVIRONMENT.items():
        monkeypatch.setenv(name, value)
    # The real function replaces the log handlers of the whole test run.
    monkeypatch.setattr(logging_config, "configure_logging", lambda: None)


@pytest.fixture
def started(monkeypatch: pytest.MonkeyPatch) -> list[tuple[Any, dict[str, Any]]]:
    """Every server start, recorded instead of listening on a real port."""
    starts: list[tuple[Any, dict[str, Any]]] = []
    monkeypatch.setattr(uvicorn, "run", lambda app, **options: starts.append((app, options)))
    return starts


def test_starts_one_server_that_other_containers_can_reach(
    started: list[tuple[Any, dict[str, Any]]],
) -> None:
    runpy.run_module("app.main", run_name="__main__")

    [(app, options)] = started
    assert (options["host"], options["port"]) == ("0.0.0.0", 8080)  # noqa: S104
    assert options["log_config"] is None, "uvicorn would replace our JSON logging"
    assert TestClient(app).get("/health/live").status_code == 200


def test_does_not_start_when_a_setting_is_missing(
    started: list[tuple[Any, dict[str, Any]]], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("DATABASE_URL")

    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        runpy.run_module("app.main", run_name="__main__")

    assert started == []
