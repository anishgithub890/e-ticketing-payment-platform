from psycopg import Connection
from psycopg.rows import TupleRow
from psycopg_pool import ConnectionPool

type Database = ConnectionPool[Connection[TupleRow]]


def create_pool(url: str) -> Database:
    return ConnectionPool(
        url,
        min_size=1,
        max_size=10,
        timeout=3,
        # Notices a lost network path. Slow queries are stopped by the login's statement_timeout.
        kwargs={"connect_timeout": 3, "tcp_user_timeout": 5000, "options": "-c timezone=UTC"},
        open=False,
        # Replaces connections that died while idle, for example after a database restart.
        check=ConnectionPool.check_connection,
    )
