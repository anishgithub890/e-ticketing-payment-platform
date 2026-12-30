from dataclasses import dataclass
from typing import Any
from uuid import uuid4

import psycopg
from fastapi.testclient import TestClient
from httpx import Response

PAYMENT_SECRET = "payment-test-secret"  # noqa: S105
TICKET_SECRET = "ticket-test-secret"  # noqa: S105

type Json = dict[str, Any]


def payment_event(**data: Any) -> Json:
    return {
        "eventId": str(uuid4()),
        "type": "payment.succeeded",
        "occurredAt": "2026-12-30T12:00:00.123Z",
        "correlationId": "test-request",
        "data": {
            "paymentId": str(uuid4()),
            "orderId": str(uuid4()),
            "transactionId": str(uuid4()),
            "transactionNo": f"TXN-{uuid4().hex}",
            "amountMinor": 70000,
            "currency": "AED",
            "method": "CARD",
            **data,
        },
    }


@dataclass(frozen=True)
class Ledger:
    client: TestClient

    def send(self, event: Json) -> Response:
        response: Response = self.client.post(
            "/internal/events",
            json=event,
            headers={"X-Client-Id": "payment-service", "X-Client-Secret": PAYMENT_SECRET},
        )
        return response

    def read(self, path: str) -> Response:
        response: Response = self.client.get(
            f"/internal/{path}",
            headers={"X-Client-Id": "ticket-service", "X-Client-Secret": TICKET_SECRET},
        )
        return response


def count(connection: psycopg.Connection, table: str) -> int:
    query = {
        "journals": "SELECT count(*) FROM journal_entries",
        "lines": "SELECT count(*) FROM ledger_entries",
    }[table]
    row = connection.execute(query.encode()).fetchone()
    assert row is not None
    return int(row[0])


def change_history(owner: psycopg.Connection, sql: str) -> None:
    """Posted records cannot be changed, not even by the owner. Tests switch that off briefly."""
    tables = ("journal_entries", "ledger_entries")
    disable, enable = (
        "".join(f"ALTER TABLE {table} {action} TRIGGER {table}_append_only;" for table in tables)
        for action in ("DISABLE", "ENABLE")
    )
    owner.execute(f"BEGIN; {disable} {sql}; {enable} COMMIT".encode())
