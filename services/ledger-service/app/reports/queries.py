from datetime import datetime
from uuid import UUID

from psycopg.rows import dict_row

from app.common.api_response import ApiModel, PageMeta
from app.common.database import Database


class JournalLine(ApiModel):
    account_code: str
    account_name: str
    direction: str
    amount_minor: int


class Journal(ApiModel):
    journal_id: UUID
    event_id: UUID
    event_type: str
    transaction_id: UUID
    transaction_no: str
    order_id: UUID
    description: str
    amount_minor: int
    currency: str
    occurred_at: datetime
    posted_at: datetime
    lines: list[JournalLine]


class AccountBalance(ApiModel):
    code: str
    name: str
    type: str
    normal_side: str
    debit_minor: int
    credit_minor: int
    # Positive when the account is on its normal side.
    balance_minor: int


class TrialBalance(ApiModel):
    journal_count: int
    debit_minor: int
    credit_minor: int
    is_balanced: bool
    accounts: list[AccountBalance]


def list_journals(database: Database, page: int, limit: int) -> tuple[list[Journal], PageMeta]:
    with database.connection() as connection, connection.cursor(row_factory=dict_row) as cursor:
        cursor.execute("SELECT count(*) AS total FROM journal_entries")
        counted = cursor.fetchone()
        # Lines are collected in the same statement, so a journal is never shown without them.
        cursor.execute(
            """SELECT j.id AS journal_id, event_id, event_type, transaction_id, transaction_no,
                 order_id, description, j.amount_minor, currency, occurred_at, posted_at,
                 (SELECT json_agg(json_build_object('account_code', a.code, 'account_name', a.name,
                      'direction', l.direction, 'amount_minor', l.amount_minor) ORDER BY l.id)
                  FROM ledger_entries l JOIN ledger_accounts a ON a.id = l.account_id
                  WHERE l.journal_id = j.id) AS lines
               FROM journal_entries j ORDER BY posted_at DESC, j.id LIMIT %s OFFSET %s""",
            (limit, (page - 1) * limit),
        )
        journals = [Journal.model_validate(row) for row in cursor.fetchall()]
    total = counted["total"] if counted else 0
    return journals, PageMeta(total=total, page=page, limit=limit)


def trial_balance(database: Database, before: datetime) -> TrialBalance:
    """Totals of everything that happened up to the cutoff. One statement, so one point in time."""
    with database.connection() as connection, connection.cursor(row_factory=dict_row) as cursor:
        cursor.execute(
            """WITH counted AS (SELECT id FROM journal_entries WHERE occurred_at <= %s),
                 totals AS (
                   SELECT account_id,
                     coalesce(sum(amount_minor) FILTER (WHERE direction = 'DEBIT'), 0) AS debit,
                     coalesce(sum(amount_minor) FILTER (WHERE direction = 'CREDIT'), 0) AS credit
                   FROM ledger_entries WHERE journal_id IN (SELECT id FROM counted)
                   GROUP BY account_id)
               SELECT code, name, type, normal_side, (SELECT count(*) FROM counted) AS journals,
                 coalesce(debit, 0)::bigint AS debit_minor,
                 coalesce(credit, 0)::bigint AS credit_minor
               FROM ledger_accounts LEFT JOIN totals ON account_id = id ORDER BY code""",
            (before,),
        )
        rows = cursor.fetchall()
    accounts = [
        AccountBalance(
            code=row["code"],
            name=row["name"],
            type=row["type"],
            normal_side=row["normal_side"],
            debit_minor=row["debit_minor"],
            credit_minor=row["credit_minor"],
            balance_minor=(row["debit_minor"] - row["credit_minor"])
            * (1 if row["normal_side"] == "DEBIT" else -1),
        )
        for row in rows
    ]
    debits = sum(account.debit_minor for account in accounts)
    credits = sum(account.credit_minor for account in accounts)
    return TrialBalance(
        journal_count=rows[0]["journals"] if rows else 0,
        debit_minor=debits,
        credit_minor=credits,
        is_balanced=debits == credits,
        accounts=accounts,
    )
