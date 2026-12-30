import pytest

from app.config import load_settings

VALID = {
    "DATABASE_URL": "postgres://u:p@db:5432/ledger_db",
    "PAYMENT_CLIENT_SECRET_SHA256": "a" * 64,
    "TICKET_CLIENT_SECRET_SHA256": "b" * 64,
}


@pytest.fixture(autouse=True)
def valid_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    for name, value in VALID.items():
        monkeypatch.setenv(name, value)


def test_loads_valid_settings() -> None:
    assert load_settings().database_url.path == "/ledger_db"


@pytest.mark.parametrize("name", VALID)
def test_fails_naming_the_setting_when_it_is_missing(
    name: str, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv(name)

    with pytest.raises(RuntimeError, match=name):
        load_settings()


@pytest.mark.parametrize("name", VALID)
def test_never_repeats_an_invalid_value(name: str, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(name, "secret-value")

    with pytest.raises(RuntimeError) as error:
        load_settings()

    assert "secret-value" not in str(error.value)
