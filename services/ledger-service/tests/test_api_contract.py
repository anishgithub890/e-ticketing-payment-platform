import json
import os

from tests.conftest import ROOT
from tests.support import Ledger

CONTRACT = ROOT / "contracts/ledger-service.json"


def test_the_published_api_description_is_current(ledger: Ledger) -> None:
    """After an intended API change, run: UPDATE_CONTRACTS=1 uv run pytest --no-cov -k contract"""
    actual = json.dumps(ledger.client.app.openapi(), indent=2) + "\n"  # type: ignore[attr-defined]
    if os.environ.get("UPDATE_CONTRACTS") == "1":
        CONTRACT.write_text(actual)

    assert actual == CONTRACT.read_text()
