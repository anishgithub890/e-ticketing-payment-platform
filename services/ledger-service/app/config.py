from typing import Annotated

from pydantic import PostgresDsn, StringConstraints, ValidationError
from pydantic_settings import BaseSettings

Sha256Hex = Annotated[str, StringConstraints(pattern=r"^[0-9a-fA-F]{64}$")]


class Settings(BaseSettings):
    database_url: PostgresDsn
    payment_client_secret_sha256: Sha256Hex
    ticket_client_secret_sha256: Sha256Hex


def load_settings() -> Settings:
    """Read settings and fail at startup, naming the bad settings but never their values."""
    try:
        return Settings()
    except ValidationError as error:
        names = ", ".join(str(issue["loc"][0]).upper() for issue in error.errors())
        # "from None" hides the original error, which repeats the invalid value.
        raise RuntimeError(f"Missing or invalid settings: {names}") from None
