"""Developer commands against the database (DATABASE_URL). Run from api/:

    python admin.py migrate
    python admin.py add-user coach@up.edu.ph --role coach --name "Coach"
    python admin.py add-user juan@up.edu.ph --role student --student-number 202112345
    python admin.py add-login 202112345 --name "Juan"                  # student; asks for the password
    python admin.py add-login 201900001 --name "Me" --role admin       # needs NEON_AUTH_BASE_URL too
    python admin.py new-token coach@up.edu.ph --name "coach laptop"   # prints the token once
    python admin.py revoke-tokens coach@up.edu.ph
    python admin.py sync-usage                                         # Modal, Volumes, R2 → admin dashboard
    python admin.py r2-cors https://site.example http://localhost:3000 # browsers may upload task zips to R2

Admins also need Neon Auth's own admin role to manage users from the website; add-login --role admin
gives it. For an older admin: neon neon-auth user set-role <auth user id> --roles admin --branch <branch>
"""
import argparse
import getpass
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

from auth import new_token
from db import connect


def main():
    ap = argparse.ArgumentParser(description="ICAIC admin")
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("migrate")
    p = sub.add_parser("add-user"); p.add_argument("email"); p.add_argument("--role", required=True,
        choices=["student", "coach", "admin"]); p.add_argument("--name")
    p.add_argument("--student-number", help="the website login: exactly 9 digits")
    p = sub.add_parser("add-login", help="website login with student number + password, no real email")
    p.add_argument("student_number"); p.add_argument("--name", required=True)
    p.add_argument("--role", default="student", choices=["student", "coach", "admin"])
    p = sub.add_parser("new-token"); p.add_argument("email"); p.add_argument("--name", required=True)
    p = sub.add_parser("revoke-tokens"); p.add_argument("email")
    sub.add_parser("sync-usage", help="copy Modal spend, Volume and R2 sizes into the database")
    p = sub.add_parser("r2-cors", help="let these website origins PUT task zips to R2 (replaces the bucket's CORS rules)")
    p.add_argument("origins", nargs="+")
    a = ap.parse_args()

    if a.cmd == "r2-cors":
        return r2_cors(a.origins)
    with connect() as conn:
        if a.cmd == "migrate":
            conn.execute((Path(__file__).parent / "schema.sql").read_text())
            print("schema up to date")
        elif a.cmd == "add-user":
            number = student_number(a.student_number) if a.student_number is not None else None
            conn.execute("""insert into users (email, name, role, student_number) values (lower(%s), %s, %s, %s)
                            on conflict (email) do update set role = excluded.role,
                            name = coalesce(excluded.name, users.name),
                            student_number = coalesce(excluded.student_number, users.student_number)""",
                         (a.email, a.name, a.role, number))
            print(f"{a.email}: {a.role}" + (f", student number {number}" if number else ""))
        elif a.cmd == "add-login":
            number = student_number(a.student_number)
            # Neon Auth signs in by email, but students never give one: each gets a placeholder
            # address (.invalid can never be delivered to). There is no emailed password reset;
            # reset passwords in the Neon Console.
            email = f"{number}@students.pandai.invalid"
            password = getpass.getpass(f"Password for {number}: ")
            if len(password) < 8 or password != getpass.getpass("Again: "):
                raise SystemExit("passwords must match and be at least 8 characters")
            conn.execute("""insert into users (email, name, role, student_number) values (%s, %s, %s, %s)
                            on conflict (email) do update set name = excluded.name, role = excluded.role""",
                         (email, a.name, a.role, number))
            create_auth_user(email, a.name, password)  # if this fails, the users row rolls back
            if a.role == "admin":
                # Neon Auth's admin role lets this account create users from the website.
                conn.execute("""update neon_auth."user" set role = 'admin' where email = %s""", (email,))
            print(f"{a.role} {number} can now sign in ({email})")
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
        elif a.cmd == "sync-usage":
            import logging

            import usage  # imports modal; only this command needs it
            logging.basicConfig(level=logging.INFO, format="%(message)s")
            usage.sync_all(conn)  # one log line per part; parts without credentials are skipped


def r2_cors(origins):
    """The website's upload page PUTs the zip to a presigned R2 URL from the browser."""
    import storage  # needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET
    for o in origins:
        if not o.startswith(("https://", "http://localhost")) or o.endswith("/"):
            raise SystemExit(f"origin must be https://host (or http://localhost:port), no trailing slash: {o!r}")
    s3, bucket = storage.client(), storage.bucket()
    try:
        print("before:", s3.get_bucket_cors(Bucket=bucket)["CORSRules"])
    except s3.exceptions.ClientError:
        print("before: no CORS rules")
    s3.put_bucket_cors(Bucket=bucket, CORSConfiguration={"CORSRules": [{
        "AllowedOrigins": origins, "AllowedMethods": ["PUT"], "AllowedHeaders": ["content-type"],
        "MaxAgeSeconds": 3600}]})
    print(f"{bucket}: browsers on {', '.join(origins)} may now upload")


def student_number(raw):
    """Exactly 9 digits, nothing else: 202401096, not 2024-01096."""
    number = raw.strip()
    if not (len(number) == 9 and number.isascii() and number.isdigit()):
        raise SystemExit(f"student number must be exactly 9 digits, got {raw!r}")
    return number


def create_auth_user(email, name, password):
    """Create the Neon Auth (Better Auth) account. The website's /api/auth proxy refuses sign-up,
    so this goes to the branch's Auth URL directly. Use the same branch as DATABASE_URL."""
    base = os.environ.get("NEON_AUTH_BASE_URL")
    if not base:
        raise SystemExit("set NEON_AUTH_BASE_URL to the same branch's Auth URL")
    req = urllib.request.Request(
        base.rstrip("/") + "/sign-up/email",
        data=json.dumps({"email": email, "name": name, "password": password}).encode(),
        # Neon Auth checks Origin against its trusted domains; localhost is one unless switched off.
        headers={"Content-Type": "application/json", "Origin": "http://localhost:3000"},
    )
    try:
        urllib.request.urlopen(req, timeout=30).close()
    except urllib.error.HTTPError as e:
        said = e.read().decode(errors="replace")[:300]
        hint = "\nThis branch does not trust localhost: allow it in Neon's Auth settings while you run this, " \
               "or add the person on the website" if "origin" in said.lower() else ""
        raise SystemExit(f"Neon Auth refused the account ({e.code}): {said}{hint}") from None


if __name__ == "__main__":
    main()
