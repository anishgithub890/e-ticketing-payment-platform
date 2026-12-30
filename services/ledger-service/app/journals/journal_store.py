from uuid import UUID, uuid4

from psycopg import Connection
from psycopg.rows import TupleRow

from app.common.database import Database
from app.common.errors import ApiError
from app.journals.events import PaymentEvent
from app.journals.posting_rules import Line, Posting


def post_journal(database: Database, event: PaymentEvent, posting: Posting) -> tuple[UUID, bool]:
    """Post the journal once. Returns its ID and whether it is new.

    The journal and its lines are one database transaction. PostgreSQL checks the balance when
    it commits, so an unbalanced journal is never saved.
    """
    with database.connection() as connection:
        journal_id = _insert_journal(connection, event, posting.description)
        if journal_id is None:
            return _find_identical(connection, event), False
        for line in posting.lines:
            _insert_line(connection, journal_id, line)
    return journal_id, True


def _insert_journal(
    connection: Connection[TupleRow], event: PaymentEvent, description: str
) -> UUID | None:
    """Returns None if the event, its payment or its transaction is already posted.

    If another request is posting it at this moment, PostgreSQL waits for that request first.
    """
    journal_id = uuid4()
    data = event.data
    inserted = connection.execute(
        """INSERT INTO journal_entries (id, event_id, event_type, transaction_id, transaction_no,
             order_id, description, amount_minor, currency, payment_id, method, occurred_at)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, date_trunc('milliseconds', %s))
           ON CONFLICT DO NOTHING""",
        (
            journal_id,
            event.event_id,
            event.type,
            data.transaction_id,
            data.transaction_no,
            data.order_id,
            description,
            data.amount_minor,
            data.currency,
            data.payment_id,
            data.method,
            event.occurred_at,
        ),
    )
    return journal_id if inserted.rowcount == 1 else None


def _insert_line(connection: Connection[TupleRow], journal_id: UUID, line: Line) -> None:
    inserted = connection.execute(
        """INSERT INTO ledger_entries (journal_id, account_id, direction, amount_minor)
           SELECT %s, id, %s, %s FROM ledger_accounts WHERE code = %s""",
        (journal_id, line.direction, line.amount_minor, line.account_code),
    )
    if inserted.rowcount != 1:
        raise LookupError(f"Account {line.account_code} does not exist")


def _find_identical(connection: Connection[TupleRow], event: PaymentEvent) -> UUID:
    """A repeated event is fine. The same event, payment or transaction with other values never is.

    Journals from before payment and method were stored have NULL there, which cannot be compared.
    """
    data = event.data
    existing = connection.execute(
        """SELECT id,
             event_id = %(event_id)s AND event_type = %(type)s
             AND transaction_id = %(transaction_id)s AND transaction_no = %(transaction_no)s
             AND order_id = %(order_id)s
             AND amount_minor = %(amount_minor)s AND currency = %(currency)s
             AND occurred_at = date_trunc('milliseconds', %(occurred_at)s)
             AND coalesce(payment_id = %(payment_id)s, true)
             AND coalesce(method = %(method)s, true) AS is_identical
           FROM journal_entries
           WHERE event_id = %(event_id)s OR (event_type = %(type)s AND (
             transaction_id = %(transaction_id)s OR transaction_no = %(transaction_no)s
             OR payment_id = %(payment_id)s))""",
        {
            "event_id": event.event_id,
            "type": event.type,
            "occurred_at": event.occurred_at,
            **data.model_dump(),
        },
    ).fetchall()
    if len(existing) != 1 or not existing[0][1]:
        raise ApiError(409, "EVENT_CONFLICT", "The event does not match what was already posted.")
    journal_id: UUID = existing[0][0]
    return journal_id
