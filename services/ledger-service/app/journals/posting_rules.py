"""Decides which accounts a business event affects. This is the only place that knows them."""

from collections.abc import Callable
from dataclasses import dataclass
from typing import Literal

from app.common.errors import ApiError
from app.journals.events import PaymentEvent

GATEWAY_CLEARING = "1010"
TICKET_SALES_REVENUE = "4000"


@dataclass(frozen=True)
class Line:
    account_code: str
    direction: Literal["DEBIT", "CREDIT"]
    amount_minor: int


@dataclass(frozen=True)
class Posting:
    description: str
    lines: tuple[Line, ...]


def payment_succeeded(event: PaymentEvent) -> Posting:
    """The gateway now owes us the money (asset up), and we have earned it (revenue up)."""
    amount = event.data.amount_minor
    return Posting(
        description=f"Ticket sale paid by {event.data.method}",
        lines=(
            Line(GATEWAY_CLEARING, "DEBIT", amount),
            Line(TICKET_SALES_REVENUE, "CREDIT", amount),
        ),
    )


RULES: dict[str, Callable[[PaymentEvent], Posting]] = {"payment.succeeded": payment_succeeded}


def posting_for(event: PaymentEvent) -> Posting:
    rule = RULES.get(event.type)
    if rule is None:
        raise ApiError(422, "UNSUPPORTED_EVENT", "This event type is not supported.")
    return rule(event)
