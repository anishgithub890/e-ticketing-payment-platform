from concurrent.futures import ThreadPoolExecutor
from typing import Any
from uuid import uuid4

import psycopg
import pytest

from tests.support import Json, Ledger, change_history, count, payment_event


def test_a_payment_becomes_one_journal_with_two_lines(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    event = payment_event()

    response = ledger.send(event)

    assert response.status_code == 201
    row = owner.execute(
        """SELECT id::text, event_id::text, transaction_id::text, order_id::text, amount_minor,
             currency, to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
           FROM journal_entries"""
    ).fetchone()
    assert row == (
        response.json()["data"]["journalId"],
        event["eventId"],
        event["data"]["transactionId"],
        event["data"]["orderId"],
        70000,
        "AED",
        event["occurredAt"],
    )
    assert owner.execute(
        """SELECT code, direction, amount_minor FROM ledger_entries
           JOIN ledger_accounts a ON a.id = account_id ORDER BY code"""
    ).fetchall() == [("1010", "DEBIT", 70000), ("4000", "CREDIT", 70000)]


def test_key_5_the_same_event_ten_times_makes_one_journal(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    event = payment_event()

    responses = [ledger.send(event) for _ in range(10)]

    assert [response.status_code for response in responses] == [201] + [200] * 9
    assert len({response.json()["data"]["journalId"] for response in responses}) == 1
    assert (count(owner, "journals"), count(owner, "lines")) == (1, 2)


def test_key_5_twenty_simultaneous_copies_make_one_journal(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    event = payment_event()

    with ThreadPoolExecutor(20) as threads:
        responses = list(threads.map(lambda _: ledger.send(event), range(20)))

    assert sorted(response.status_code for response in responses) == [200] * 19 + [201]
    assert (count(owner, "journals"), count(owner, "lines")) == (1, 2)


@pytest.mark.parametrize(
    "changes",
    [
        {"amountMinor": 1},
        {"orderId": str(uuid4())},
        {"transactionId": str(uuid4())},
        {"transactionNo": "TXN-OTHER"},
        {"paymentId": str(uuid4())},
        {"method": "QR"},
    ],
)
def test_key_13_the_same_event_id_with_other_values_is_refused(
    ledger: Ledger,
    owner: psycopg.Connection,
    changes: Json,
    caplog: pytest.LogCaptureFixture,
) -> None:
    event = payment_event()
    ledger.send(event)

    response = ledger.send({**event, "data": {**event["data"], **changes}})

    assert response.status_code == 409
    assert response.json()["error"]["code"] == "EVENT_CONFLICT"
    assert (count(owner, "journals"), count(owner, "lines")) == (1, 2)
    assert "Event refused with EVENT_CONFLICT" in caplog.text


def test_the_same_event_with_another_time_is_refused(ledger: Ledger) -> None:
    event = payment_event()
    ledger.send(event)

    assert ledger.send({**event, "occurredAt": "2026-12-30T12:00:00.124Z"}).status_code == 409
    # The same moment, written for another time zone.
    assert ledger.send({**event, "occurredAt": "2026-12-30T16:00:00.123+04:00"}).status_code == 200


def test_of_simultaneous_conflicting_events_exactly_one_version_is_posted(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    first = payment_event()
    second = {**first, "data": {**first["data"], "transactionNo": "TXN-OTHER"}}

    with ThreadPoolExecutor(20) as threads:
        responses = list(threads.map(ledger.send, [first, second] * 10))

    assert sorted(response.status_code for response in responses) == [200] * 9 + [201] + [409] * 10
    winners = {index % 2 for index, response in enumerate(responses) if response.is_success}
    assert len(winners) == 1
    assert (count(owner, "journals"), count(owner, "lines")) == (1, 2)


@pytest.mark.parametrize("field", ["transactionNo", "paymentId"])
def test_a_reference_or_payment_cannot_be_used_by_two_transactions(
    ledger: Ledger, owner: psycopg.Connection, field: str
) -> None:
    first = payment_event()
    ledger.send(first)

    response = ledger.send(payment_event(**{field: first["data"][field]}))

    assert response.status_code == 409
    assert count(owner, "journals") == 1


def test_a_journal_from_before_these_facts_were_stored_is_compared_with_what_is_known(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    event = payment_event()
    ledger.send(event)
    change_history(owner, "UPDATE journal_entries SET payment_id = NULL, method = NULL")

    assert ledger.send(event).status_code == 200
    changed = {**event, "data": {**event["data"], "transactionNo": "TXN-OTHER"}}
    assert ledger.send(changed).status_code == 409


def test_a_transaction_cannot_be_posted_again_under_a_new_event(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    event = payment_event()
    ledger.send(event)

    response = ledger.send({**event, "eventId": str(uuid4())})

    assert response.status_code == 409
    assert count(owner, "journals") == 1


def test_an_event_that_mixes_two_posted_payments_is_refused(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    first, second = payment_event(), payment_event()
    ledger.send(first)
    ledger.send(second)

    assert ledger.send({**first, "data": second["data"]}).status_code == 409
    assert count(owner, "journals") == 2


def test_an_unsupported_event_is_refused(ledger: Ledger, owner: psycopg.Connection) -> None:
    response = ledger.send({**payment_event(), "type": "payment.failed"})

    assert response.status_code == 422
    assert response.json()["error"]["code"] == "UNSUPPORTED_EVENT"
    assert count(owner, "journals") == 0


@pytest.mark.parametrize(
    "changes",
    [
        {"amountMinor": 0},
        {"amountMinor": -1},
        {"amountMinor": 1.5},
        {"amountMinor": "70000"},
        {"amountMinor": True},
        {"amountMinor": 2**53},
        {"currency": "aed"},
        {"currency": "USD"},
        {"orderId": "x"},
        {"transactionNo": "TXN\u0000"},
        {"extra": 1},
    ],
)
def test_invalid_data_is_refused(ledger: Ledger, changes: dict[str, Any]) -> None:
    response = ledger.send(payment_event(**changes))

    assert response.status_code == 400
    assert response.json()["error"]["code"] == "INVALID_REQUEST"
    assert f"Check data.{next(iter(changes))}." in response.json()["error"]["details"]


@pytest.mark.parametrize(
    "occurred_at",
    [
        "2026-12-30T12:00:00",
        "yesterday",
        None,
        0,
        "0",
        "1999-12-31T23:59:59Z",
        "9999-12-31T23:59:59-12:00",
    ],
)
def test_an_unclear_or_impossible_time_is_refused(ledger: Ledger, occurred_at: object) -> None:
    assert ledger.send({**payment_event(), "occurredAt": occurred_at}).status_code == 400


def test_if_a_line_cannot_be_saved_no_journal_is_saved_either(
    ledger: Ledger, owner: psycopg.Connection, caplog: pytest.LogCaptureFixture
) -> None:
    event = payment_event()
    owner.execute("UPDATE ledger_accounts SET code = 'moved' WHERE code = '4000'")
    try:
        failed = ledger.send(event)
        assert count(owner, "journals") == 0
    finally:
        owner.execute("UPDATE ledger_accounts SET code = '4000' WHERE code = 'moved'")

    assert failed.status_code == 500
    assert "moved" not in failed.text
    [record] = [entry for entry in caplog.records if entry.message == "Posting failed"]
    assert str(record.__dict__["context"]["orderId"]) == event["data"]["orderId"]
    assert ledger.send(event).status_code == 201


def test_when_the_database_is_too_slow_the_sender_is_told_to_try_again(
    ledger: Ledger, owner: psycopg.Connection
) -> None:
    event = payment_event()
    with owner.transaction():
        owner.execute("LOCK TABLE journal_entries IN ACCESS EXCLUSIVE MODE")
        response = ledger.send(event)

    assert response.status_code == 503
    assert response.json()["error"]["code"] == "SERVICE_BUSY"
    assert ledger.send(event).status_code == 201
