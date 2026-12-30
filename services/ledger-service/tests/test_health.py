import pytest
from fastapi.testclient import TestClient

from app.api import create_app
from app.common.database import create_pool
from tests.support import Ledger


def test_ready_returns_ok_when_the_database_answers(ledger: Ledger) -> None:
    response = ledger.client.get("/health/ready")

    assert response.status_code == 200
    assert response.json() == {
        "success": True,
        "data": {"status": "ready"},
        "error": None,
        "meta": None,
    }


def test_when_the_database_is_down_live_is_ok_and_ready_is_503_without_details(
    caplog: pytest.LogCaptureFixture,
) -> None:
    app = create_app(create_pool("postgresql://ledger_app:x@127.0.0.1:1/ledger_db"), {})
    with TestClient(app) as client:
        live = client.get("/health/live")
        ready = client.get("/health/ready")

    assert live.status_code == 200
    assert ready.status_code == 503
    assert ready.json()["error"]["code"] == "NOT_READY"
    assert "ledger_app" not in ready.text
    assert "Readiness check failed" in caplog.text
