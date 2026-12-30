import pytest

from app.common.errors import ApiError
from app.journals.events import PaymentEvent
from app.journals.posting_rules import Line, posting_for
from tests.support import payment_event


def test_a_ticket_sale_debits_the_gateway_and_credits_revenue() -> None:
    """The database cannot check that the right accounts are used, so this test does."""
    posting = posting_for(PaymentEvent.model_validate(payment_event(amountMinor=70000)))

    assert posting.lines == (Line("1010", "DEBIT", 70000), Line("4000", "CREDIT", 70000))
    assert posting.description == "Ticket sale paid by CARD"


def test_an_unknown_event_type_is_refused() -> None:
    event = PaymentEvent.model_validate({**payment_event(), "type": "payment.failed"})

    with pytest.raises(ApiError) as error:
        posting_for(event)

    assert (error.value.status_code, error.value.code) == (422, "UNSUPPORTED_EVENT")
