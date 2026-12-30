from pydantic import PostgresDsn, ValidationError
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: PostgresDsn


def load_settings() -> Settings:
    """Read settings and fail at startup, naming the bad settings but never their values."""
    try:
        return Settings()
    except ValidationError as error:
        names = ", ".join(str(issue["loc"][0]).upper() for issue in error.errors())
        # "from None" hides the original error, which repeats the invalid value.
        raise RuntimeError(f"Missing or invalid settings: {names}") from None
