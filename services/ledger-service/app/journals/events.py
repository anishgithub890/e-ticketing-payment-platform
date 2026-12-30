import re
from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BeforeValidator, Field, StringConstraints

from app.common.api_response import ApiModel

# The largest whole number that JavaScript, used by two other parts, can hold exactly.
MAX_AMOUNT = 2**53 - 1

Reference = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9-]{1,64}$")]


def require_iso_text(value: object) -> object:
    """A plain number would otherwise be read as seconds since 1970."""
    if not isinstance(value, str) or not re.match(r"\d{4}-\d{2}-\d{2}T", value):
        raise ValueError("Use an ISO 8601 time")
    return value


# A posted journal can never be corrected in place, so an impossible time must not get in.
EventTime = Annotated[
    AwareDatetime,
    BeforeValidator(require_iso_text),
    Field(ge=datetime(2000, 1, 1, tzinfo=UTC), lt=datetime(9000, 1, 1, tzinfo=UTC)),
]


class PaymentData(ApiModel):
    payment_id: UUID
    order_id: UUID
    transaction_id: UUID
    transaction_no: Reference
    amount_minor: Annotated[int, Field(strict=True, gt=0, le=MAX_AMOUNT)]
    # The reports add amounts up, which only makes sense within one currency.
    currency: Literal["AED"]
    method: Annotated[str, StringConstraints(pattern=r"^[A-Z0-9_]{1,32}$")]


class PaymentEvent(ApiModel):
    event_id: UUID
    type: Annotated[str, StringConstraints(pattern=r"^[a-z._]{1,64}$")]
    occurred_at: EventTime
    correlation_id: Reference | None = None
    data: PaymentData
