"""Neon Postgres. One short connection per request (DATABASE_URL is Neon's pooled URL)."""
import os
from contextlib import contextmanager

import psycopg
from psycopg.rows import dict_row


@contextmanager
def connect():
    # prepare_threshold=None: Neon's pooler runs in transaction mode, no server-side prepares.
    with psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row, prepare_threshold=None) as conn:
        yield conn  # commits on success, rolls back on error


def get_conn():
    """FastAPI dependency."""
    with connect() as conn:
        yield conn
