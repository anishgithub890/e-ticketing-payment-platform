import json
import logging
from datetime import UTC, datetime

from app.common.correlation import correlation_id


class JsonFormatter(logging.Formatter):
    """One JSON object per line. Extra fields are passed with extra={"context": {...}}."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "service": "ledger-service",
            "logger": record.name,
            "message": record.getMessage(),
            **getattr(record, "context", {}),
        }
        if current := correlation_id.get():
            entry = {**entry, "correlationId": current}
        if record.exc_info:
            entry = {**entry, "exception": self.formatException(record.exc_info)}
        return json.dumps(entry, default=str)


def configure_logging() -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    logging.basicConfig(level=logging.INFO, handlers=[handler], force=True)
