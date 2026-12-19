"""Developer commands against the database (DATABASE_URL). Run from api/:

    python admin.py migrate
    python admin.py add-user coach@up.edu.ph --role coach --name "Coach"
    python admin.py add-user juan@up.edu.ph --role student --student-number 2021-12345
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
    p.add_argument("--student-number", help="the website login; dashes and spaces are dropped")
    p = sub.add_parser("new-token"); p.add_argument("email"); p.add_argument("--name", required=True)
    p = sub.add_parser("revoke-tokens"); p.add_argument("email")
    a = ap.parse_args()

    with connect() as conn:
        if a.cmd == "migrate":
            conn.execute((Path(__file__).parent / "schema.sql").read_text())
            print("schema up to date")
        elif a.cmd == "add-user":
            number = "".join(c for c in a.student_number if c.isdigit()) if a.student_number else None
            if a.student_number is not None and not number:
                raise SystemExit("--student-number must contain digits")
            conn.execute("""insert into users (email, name, role, student_number) values (lower(%s), %s, %s, %s)
                            on conflict (email) do update set role = excluded.role,
                            name = coalesce(excluded.name, users.name),
                            student_number = coalesce(excluded.student_number, users.student_number)""",
                         (a.email, a.name, a.role, number))
            print(f"{a.email}: {a.role}" + (f", student number {number}" if number else ""))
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
