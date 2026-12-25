"""A throwaway Postgres in Docker for the tests and the demo.

    python dev/pg.py icaic_test     starts it if needed, prints the database's URL
"""
import subprocess
import sys
import time

import psycopg

NAME, PORT = "icaic-pg", 55432
SERVER = f"postgresql://postgres:local@127.0.0.1:{PORT}"


def url(database: str, fresh=False) -> str:
    if not subprocess.run(["docker", "ps", "-q", "-f", f"name=^{NAME}$"], capture_output=True, text=True, check=True).stdout:
        subprocess.run(["docker", "run", "--rm", "-d", "--name", NAME, "-e", "POSTGRES_PASSWORD=local", "-p",
                        f"127.0.0.1:{PORT}:5432", "postgres:17-alpine"], check=True, stdout=sys.stderr)
    for _ in range(60):
        try:
            with psycopg.connect(f"{SERVER}/postgres", autocommit=True, connect_timeout=2) as conn:
                if fresh:
                    conn.execute(f'drop database if exists "{database}" with (force)')
                if not conn.execute("select 1 from pg_database where datname = %s", (database,)).fetchone():
                    conn.execute(f'create database "{database}"')
            return f"{SERVER}/{database}"
        except psycopg.OperationalError:
            time.sleep(0.5)  # still starting
    raise SystemExit(f"Postgres did not start: docker logs {NAME}")


if __name__ == "__main__":
    print(url(sys.argv[1]))
