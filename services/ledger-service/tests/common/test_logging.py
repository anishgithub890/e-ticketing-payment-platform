import json
import logging
import sys

from app.common.correlation import correlation_id
from app.common.logging_config import JsonFormatter


def test_logs_are_json_with_context_correlation_id_and_exception() -> None:
    token = correlation_id.set("request-1")
    try:
        raise ValueError("boom")
    except ValueError:
        record = logging.LogRecord("t", logging.ERROR, "", 0, "failed %s", ("x",), sys.exc_info())
        record.context = {"orderId": "o-1"}
        entry = json.loads(JsonFormatter().format(record))
    finally:
        correlation_id.reset(token)

    assert entry["message"] == "failed x"
    assert (entry["orderId"], entry["correlationId"]) == ("o-1", "request-1")
    assert "boom" in entry["exception"]
