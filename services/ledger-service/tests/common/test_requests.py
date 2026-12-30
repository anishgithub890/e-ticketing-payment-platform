from collections.abc import Iterator

import pytest

from tests.support import PAYMENT_SECRET, TICKET_SECRET, Ledger, payment_event

BALANCE = "/internal/trial-balance?before=2030-01-01T00:00:00Z"


@pytest.mark.parametrize(
    ("client_id", "secret"),
    [
        ("payment-service", "wrong"),
        ("payment-service", TICKET_SECRET),
        ("unknown", PAYMENT_SECRET),
        ("", ""),
    ],
)
def test_wrong_credentials_are_refused(ledger: Ledger, client_id: str, secret: str) -> None:
    headers = {"X-Client-Id": client_id, "X-Client-Secret": secret}

    responses = [
        ledger.client.post("/internal/events", json=payment_event(), headers=headers),
        ledger.client.get("/internal/journal-entries", headers=headers),
        ledger.client.get(BALANCE, headers=headers),
    ]

    assert [response.status_code for response in responses] == [401, 401, 401]


def test_each_service_may_use_only_its_own_routes(ledger: Ledger) -> None:
    payment = {"X-Client-Id": "payment-service", "X-Client-Secret": PAYMENT_SECRET}
    ticket = {"X-Client-Id": "ticket-service", "X-Client-Secret": TICKET_SECRET}

    responses = [
        ledger.client.post("/internal/events", json=payment_event(), headers=ticket),
        ledger.client.get("/internal/journal-entries", headers=payment),
        ledger.client.get(BALANCE, headers=payment),
    ]

    assert [response.status_code for response in responses] == [403, 403, 403]


def test_unknown_addresses_use_the_shared_error_shape(ledger: Ledger) -> None:
    response = ledger.client.get("/unknown", headers={"X-Correlation-Id": "request-1"})

    assert response.status_code == 404
    assert response.headers["x-correlation-id"] == "request-1"
    assert response.json() == {
        "success": False,
        "data": None,
        "error": {"code": "NOT_FOUND", "message": "This address does not exist.", "details": []},
        "meta": {"correlationId": "request-1"},
    }


def test_an_unsafe_correlation_id_is_replaced(ledger: Ledger) -> None:
    response = ledger.client.get("/health/live", headers={"X-Correlation-Id": "bad value{}"})

    assert response.headers["x-correlation-id"] != "bad value{}"


def test_a_wrong_method_is_refused(ledger: Ledger) -> None:
    response = ledger.client.get("/internal/events")

    assert response.status_code == 405
    assert response.json()["error"]["code"] == "INVALID_REQUEST"


def test_large_bodies_and_bodies_of_unknown_length_are_refused(ledger: Ledger) -> None:
    def chunks() -> Iterator[bytes]:
        yield b"{}"

    large = ledger.client.post("/internal/events", content=b"x" * 20_000)
    streamed = ledger.client.post("/internal/events", content=chunks())

    assert (large.status_code, streamed.status_code) == (413, 413)
