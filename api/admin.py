"""Developer commands against the database (DATABASE_URL). Run from api/:

    python admin.py migrate
    python admin.py add-user coach@up.edu.ph --role coach --name "Coach"
    python admin.py new-token coach@up.edu.ph --name "coach laptop"   # prints the token once
    python admin.py revoke-tokens coach@up.edu.ph
"""
import argparse
from pathlib import Path

from auth import new_token
from db import connect


def main():
    ap = argparse.ArgumentParser(description="ICAIC admin")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("migrate")
    p = sub.add_parser("add-user"); p.add_argument("email"); p.add_argument("--role", required=True,
        choices=["student", "coach", "admin"]); p.add_argument("--name")
    p = sub.add_parser("new-token"); p.add_argument("email"); p.add_argument("--name", required=True)
    p = sub.add_parser("revoke-tokens"); p.add_argument("email")
    a = ap.parse_args()

    with connect() as conn:
        if a.cmd == "migrate":
            conn.execute((Path(__file__).parent / "schema.sql").read_text())
            print("schema up to date")
        elif a.cmd == "add-user":
            conn.execute("""insert into users (email, name, role) values (lower(%s), %s, %s)
                            on conflict (email) do update set role = excluded.role,
                            name = coalesce(excluded.name, users.name)""", (a.email, a.name, a.role))
            print(f"{a.email}: {a.role}")
        elif a.cmd == "new-token":
            user = conn.execute("select id from users where email = lower(%s)", (a.email,)).fetchone()
            if user is None:
                raise SystemExit(f"no user {a.email}; add-user first")
            token, digest = new_token()
            conn.execute("insert into api_tokens (user_id, token_hash, name) values (%s, %s, %s)",
                         (user["id"], digest, a.name))
            print("Give this token to the user privately. It is shown only once:\n" + token)
        elif a.cmd == "revoke-tokens":
            n = conn.execute("""update api_tokens set revoked_at = now() where revoked_at is null
                                and user_id = (select id from users where email = lower(%s))""",
                             (a.email,)).rowcount
            print(f"revoked {n} token(s)")


if __name__ == "__main__":
    main()
