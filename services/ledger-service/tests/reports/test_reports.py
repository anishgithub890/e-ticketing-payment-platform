import psycopg
import pytest

from tests.support import Ledger, payment_event


def test_journals_are_listed_newest_first_with_their_lines(ledger: Ledger) -> None:
    for amount in (100, 200, 300):
        ledger.send(payment_event(amountMinor=amount))

    first = ledger.read("journal-entries?limit=2").json()
    second = ledger.read("journal-entries?limit=2&page=2").json()

    amounts = [[row["amountMinor"] for row in page["data"]] for page in (first, second)]
    assert amounts == [[300, 200], [100]]
    assert first["meta"] == {"total": 3, "page": 1, "limit": 2}
    assert first["data"][0]["occurredAt"] == "2026-12-30T12:00:00.123000Z"
    assert first["data"][0]["lines"] == [
        {
            "accountCode": "1010",
            "accountName": "Payment Gateway Clearing",
            "direction": "DEBIT",
            "amountMinor": 300,
        },
        {
            "accountCode": "4000",
            "accountName": "Ticket Sales Revenue",
            "direction": "CREDIT",
            "amountMinor": 300,
        },
    ]


def test_the_trial_balance_counts_up_to_and_including_the_cutoff(ledger: Ledger) -> None:
    ledger.send({**payment_event(amountMinor=100), "occurredAt": "2026-01-01T00:00:00.000Z"})
    ledger.send({**payment_event(amountMinor=250), "occurredAt": "2026-01-01T00:00:00.001Z"})

    early = ledger.read("trial-balance?before=2026-01-01T00:00:00.000Z").json()["data"]
    late = ledger.read("trial-balance?before=2027-01-01T00:00:00Z").json()["data"]

    assert (early["journalCount"], early["debitMinor"], early["creditMinor"]) == (1, 100, 100)
    assert (late["journalCount"], late["isBalanced"]) == (2, True)
    assert [
        (account["code"], account["debitMinor"], account["creditMinor"], account["balanceMinor"])
        for account in late["accounts"]
    ] == [("1010", 350, 0, 350), ("4000", 0, 350, 350)]


def test_an_empty_ledger_is_balanced_and_shows_every_account(ledger: Ledger) -> None:
    balance = ledger.read("trial-balance?before=2030-01-01T00:00:00Z").json()["data"]

    assert (balance["journalCount"], balance["isBalanced"]) == (0, True)
    assert len(balance["accounts"]) == 2


@pytest.mark.parametrize(
    "path",
    [
        "journal-entries?page=0",
        "journal-entries?limit=101",
        "journal-entries?limit=x",
        "trial-balance",
        "trial-balance?before=2026-01-01T00:00:00",
    ],
)
def test_invalid_queries_are_refused(ledger: Ledger, owner: psycopg.Connection, path: str) -> None:
    assert ledger.read(path).status_code == 400
