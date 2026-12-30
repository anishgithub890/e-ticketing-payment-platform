"""Rules that PostgreSQL enforces, whatever the service's code does."""

from uuid import UUID, uuid4

import psycopg
import pytest
from psycopg.errors import CheckViolation, InsufficientPrivilege, RaiseException, UniqueViolation

from tests.support import count

GATEWAY, REVENUE = 1, 2
type Line = tuple[int, str, int]


def insert(
    connection: psycopg.Connection,
    lines: list[Line],
    amount: int = 100,
    event_type: str = "payment.succeeded",
    transaction_id: UUID | None = None,
) -> UUID:
    journal_id = uuid4()
    with connection.transaction():
        connection.execute(
            """INSERT INTO journal_entries (id, event_id, event_type, transaction_id,
                 transaction_no, order_id, description, amount_minor, currency, occurred_at)
               VALUES (%s, %s, %s, %s, %s, %s, 'test', %s, 'AED', now())""",
            (
                journal_id,
                uuid4(),
                event_type,
                transaction_id or uuid4(),
                f"TXN-{uuid4().hex}",
                uuid4(),
                amount,
            ),
        )
        add_lines(connection, journal_id, lines)
    return journal_id


def add_lines(connection: psycopg.Connection, journal_id: UUID, lines: list[Line]) -> None:
    with connection.transaction():
        for account, direction, amount in lines:
            connection.execute(
                """INSERT INTO ledger_entries (journal_id, account_id, direction, amount_minor)
                   VALUES (%s, %s, %s, %s)""",
                (journal_id, account, direction, amount),
            )


BALANCED: list[Line] = [(GATEWAY, "DEBIT", 100), (REVENUE, "CREDIT", 100)]


@pytest.mark.parametrize(
    "lines",
    [
        [],
        [(GATEWAY, "DEBIT", 100)],
        [(GATEWAY, "DEBIT", 100), (REVENUE, "CREDIT", 99)],
        [(GATEWAY, "DEBIT", 99), (REVENUE, "CREDIT", 99)],
        [(GATEWAY, "DEBIT", 100), (REVENUE, "DEBIT", 100)],
    ],
    ids=["empty", "one line", "unbalanced", "not the journal's amount", "two debits"],
)
def test_key_6_a_wrong_journal_cannot_be_saved(
    app_login: psycopg.Connection, lines: list[Line]
) -> None:
    with pytest.raises(CheckViolation, match="is not balanced"):
        insert(app_login, lines)

    assert count(app_login, "journals") == 0


@pytest.mark.parametrize("lines", [[(GATEWAY, "DEBIT", 1)], BALANCED], ids=["one", "balanced pair"])
def test_key_6_lines_cannot_be_added_to_a_posted_journal(
    app_login: psycopg.Connection, lines: list[Line]
) -> None:
    journal_id = insert(app_login, BALANCED)

    with pytest.raises(CheckViolation, match="is not balanced"):
        add_lines(app_login, journal_id, lines)

    assert count(app_login, "lines") == 2


def test_a_journal_may_have_more_than_two_lines(app_login: psycopg.Connection) -> None:
    insert(app_login, [(GATEWAY, "DEBIT", 60), (GATEWAY, "DEBIT", 40), (REVENUE, "CREDIT", 100)])

    assert count(app_login, "lines") == 3


def test_key_17_a_transaction_can_be_reversed_once_but_never_posted_twice(
    app_login: psycopg.Connection,
) -> None:
    transaction_id = uuid4()
    reversal: list[Line] = [(REVENUE, "DEBIT", 100), (GATEWAY, "CREDIT", 100)]
    insert(app_login, BALANCED, transaction_id=transaction_id)

    insert(app_login, reversal, event_type="payment.reversed", transaction_id=transaction_id)
    with pytest.raises(UniqueViolation):
        insert(app_login, BALANCED, transaction_id=transaction_id)
    with pytest.raises(UniqueViolation):
        insert(app_login, reversal, event_type="payment.reversed", transaction_id=transaction_id)

    assert count(app_login, "journals") == 2


CHANGES = [
    "UPDATE journal_entries SET amount_minor = 1",
    "DELETE FROM journal_entries",
    "UPDATE ledger_entries SET amount_minor = 1",
    "DELETE FROM ledger_entries",
    "TRUNCATE ledger_entries, journal_entries",
]


@pytest.mark.parametrize(
    "sql", [*CHANGES, "UPDATE ledger_accounts SET name = 'x'", "DELETE FROM ledger_accounts"]
)
def test_the_app_login_may_not_change_anything(app_login: psycopg.Connection, sql: str) -> None:
    insert(app_login, BALANCED)

    with pytest.raises(InsufficientPrivilege):
        app_login.execute(sql.encode())


@pytest.mark.parametrize("sql", CHANGES)
def test_not_even_the_owner_login_can_rewrite_history(owner: psycopg.Connection, sql: str) -> None:
    insert(owner, BALANCED)

    with pytest.raises(RaiseException, match="cannot be changed or removed"):
        owner.execute(sql.encode())
