import json
import logging
import sys

import pytest

from app.config import load_settings
from app.logging_config import JsonFormatter


def test_loads_a_valid_database_url(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "postgres://u:p@db:5432/ledger_db")

    assert load_settings().database_url.path == "/ledger_db"


def test_fails_naming_the_setting_when_it_is_missing(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)

    with pytest.raises(RuntimeError, match="DATABASE_URL"):
        load_settings()


def test_never_repeats_an_invalid_value(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("DATABASE_URL", "secret-value")

    with pytest.raises(RuntimeError) as error:
        load_settings()

    assert "secret-value" not in str(error.value)


def test_logs_are_json_and_include_the_exception() -> None:
    try:
        raise ValueError("boom")
    except ValueError:
        record = logging.LogRecord("t", logging.ERROR, "", 0, "failed %s", ("x",), sys.exc_info())

    entry = json.loads(JsonFormatter().format(record))

    assert entry["message"] == "failed x"
    assert "boom" in entry["exception"]
