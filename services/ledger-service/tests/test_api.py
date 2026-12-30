from fastapi.testclient import TestClient

from app.api import create_app


def database_up() -> None:
    return None


def database_down() -> None:
    raise ConnectionError("connect failed for user ledger_app")


def test_live_returns_ok_even_when_the_database_is_down() -> None:
    client = TestClient(create_app(database_down))

    response = client.get("/health/live")

    assert response.status_code == 200


def test_ready_returns_ok_when_the_database_answers() -> None:
    client = TestClient(create_app(database_up))

    response = client.get("/health/ready")

    assert response.status_code == 200
    assert response.json() == {
        "success": True,
        "data": {"status": "ready"},
        "error": None,
        "meta": None,
    }


def test_ready_returns_503_without_leaking_details_when_the_database_is_down() -> None:
    client = TestClient(create_app(database_down))

    response = client.get("/health/ready")

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "NOT_READY"
    assert "ledger_app" not in response.text
