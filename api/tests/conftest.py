"""The API against a real Postgres, with R2 and Modal replaced by small fakes.

    docker run --rm -d --name icaic-test-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=icaic -p 127.0.0.1:55432:5432 postgres:17-alpine
    TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/icaic pytest api/tests

Every test starts from empty tables, so never point TEST_DATABASE_URL at a database that matters.
"""
import hashlib
import io
import itertools
import os
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
URL = os.environ.get("TEST_DATABASE_URL", "")


@pytest.fixture(scope="session")
def schema():
    if not URL:
        pytest.skip("set TEST_DATABASE_URL to a throwaway Postgres (see api/tests/conftest.py)")
    if "neon.tech" in URL:
        pytest.exit("TEST_DATABASE_URL points at Neon; these tests empty every table", 2)
    os.environ["DATABASE_URL"] = URL
    from db import connect
    sql = (Path(__file__).resolve().parents[1] / "schema.sql").read_text()
    with connect() as conn:
        conn.execute(sql)
        conn.execute(sql)  # idempotent: this is also the migration


class FakeModal:
    """What dispatch.py would do: calls are recorded, a test decides when and how they finish."""

    def __init__(self):
        self.calls, self.results, self.down = [], {}, False

    def spawn(self, function, *args):
        import dispatch
        if self.down:
            raise dispatch.JudgeDown("down")
        self.calls.append(SimpleNamespace(function=function, args=args, id=f"fc-{len(self.calls)}"))
        return self.calls[-1].id

    def result(self, call_id, wait_s=0):
        import dispatch
        r = self.results.get(call_id, dispatch.RUNNING)
        if isinstance(r, Exception):
            raise r
        return r

    def call(self, function, *args, wait_s=100):
        cid = self.spawn(function, *args)
        if function == "export_inputs":
            self.bucket.files[args[3].removeprefix("put:")] = b"hidden inputs"
        return cid

    def named(self, function):
        return [c for c in self.calls if c.function == function]


class FakeBucket:
    def __init__(self):
        self.files = {}


@pytest.fixture
def world(schema, monkeypatch):
    """Empty tables, a client and helpers to fill them."""
    from fastapi.testclient import TestClient

    import dispatch
    import main
    import storage
    from auth import new_token
    from db import connect

    with connect() as conn:
        tables = [r["t"] for r in conn.execute("select tablename as t from pg_tables where schemaname = 'public'")]
        conn.execute("truncate " + ", ".join(tables) + " restart identity cascade")

    modal, bucket = FakeModal(), FakeBucket()
    modal.bucket = bucket
    for name in ("spawn", "result", "call"):
        monkeypatch.setattr(dispatch, name, getattr(modal, name))
    monkeypatch.setattr(storage, "presign_put", lambda key, size, ctype, expires=0: f"put:{key}")
    monkeypatch.setattr(storage, "presign_get", lambda key, expires=0, filename=None: f"get:{key}")
    monkeypatch.setattr(storage, "size_of", lambda key: len(bucket.files[key]) if key in bucket.files else None)
    monkeypatch.setattr(storage, "read", lambda key: bucket.files[key])
    monkeypatch.setattr(storage, "open_file", lambda key, size: io.BytesIO(bucket.files[key]))
    monkeypatch.setattr(storage, "delete", lambda key: bucket.files.pop(key, None))
    return World(TestClient(main.app), connect, new_token, modal, bucket)


class World:
    def __init__(self, client, connect, new_token, modal, bucket):
        self.client, self.connect, self.new_token = client, connect, new_token
        self.modal, self.bucket = modal, bucket
        self.numbers = itertools.count(1)

    def sql(self, query, *args):
        with self.connect() as conn:
            cur = conn.execute(query, args)
            return cur.fetchall() if cur.description else None

    def user(self, name, role="student"):
        token, digest = self.new_token()
        uid = self.sql("insert into users (email, name, role) values (%s, %s, %s) returning id",
                       f"{name}@test.invalid", name, role)[0]["id"]
        self.sql("insert into api_tokens (user_id, token_hash, name) values (%s, %s, 'test')", uid, digest)
        return Person(self, uid, name, token)

    def task(self, tid, *, opened=True, minimum=0.6, sc=0.95, **spec):
        """A published problem; returns its version's id."""
        spec = {"id": tid, "title": tid.title(), "entry": "solution.py", "direction": "higher", "time_limit_s": 900,
                "size_limit_mb": 10, "gpu": False, "test_visibility": "after_date"} | spec
        from psycopg.types.json import Jsonb
        version = hashlib.sha256(f"{tid}{next(self.numbers)}".encode()).hexdigest()[:16]
        by_split = lambda x: Jsonb({s: x for s in ("prevalidation", "validation", "test")})  # noqa: E731
        with self.connect() as conn:
            conn.execute("""insert into tasks (id, title, open_at, kit_public_at) values (%s, %s,
                            case when %s then now() end, case when %s then now() end) on conflict do nothing""",
                         (tid, spec["title"], opened, opened))
            tv = conn.execute("""insert into task_versions (task_id, version, hf_repo, hf_revision, spec, min_by_split,
                                 sc_by_split) values (%s, %s, %s, 'abc', %s, %s, %s) returning id""",
                              (tid, version, f"icaic-upd/icaic-{tid}", Jsonb(spec), by_split(minimum), by_split(sc))).fetchone()["id"]
            conn.execute("update tasks set current_version_id = %s where id = %s", (tv, tid))
        return tv

    def contest(self, *versions, start="-1 hour", end="5 hours", freeze=None, **columns):
        cid = self.sql("""insert into contests (title, start_at, end_at, freeze_at)
                          values ('Mock', now() + %s::interval, now() + %s::interval, now() + %s::interval) returning id""",
                       start, end, freeze)[0]["id"]
        for col, value in columns.items():
            self.sql(f"update contests set {col} = %s where id = %s", value, cid)
        for i, tv in enumerate(versions):
            self.sql("insert into contest_tasks (contest_id, task_version_id, position) values (%s, %s, %s)", cid, tv, i)
        return cid

    def team(self, cid, name, *people):
        tid = self.sql("insert into contest_teams (contest_id, name) values (%s, %s) returning id", cid, name)[0]["id"]
        for p in people:
            self.sql("insert into contest_team_members (contest_id, team_id, user_id) values (%s, %s, %s)", cid, tid, p.id)
        return tid

    def end(self, cid):
        """Move the contest's end (and everything submitted) back in time, past the grace period."""
        self.sql("update submissions set received_at = received_at - interval '10 hours' where contest_id = %s", cid)
        self.sql("""update contests set start_at = start_at - interval '10 hours', end_at = end_at - interval '10 hours',
                    freeze_at = freeze_at - interval '10 hours' where id = %s""", cid)

    def finish(self, sid, verdict="OK", **raw):
        """The judge finishes a submission. finish(sid, validation=0.8, test=0.7)"""
        call = self.sql("select modal_call_id as c from submissions where id = %s", sid)[0]["c"]
        splits = {s: {"verdict": "OK", "raw": raw.get(s, 0.5), "error": None}
                  for s in ("prevalidation", "validation", "test")} if verdict == "OK" else {}
        self.modal.results[call] = {"verdict": verdict, "splits": splits, "error": None if splits else "boom",
                                    "traceback": None, "wall_s": 60.0, "peak_rss_mb": 100.0}


class Person:
    def __init__(self, world, uid, name, token):
        self.world, self.id, self.name = world, uid, name
        self.headers = {"Authorization": f"Bearer {token}"}

    def get(self, path, **kw):
        return self.world.client.get(path, headers=self.headers, **kw)

    def post(self, path, json=None):
        return self.world.client.post(path, headers=self.headers, json=json)

    def put(self, path, json=None):
        return self.world.client.put(path, headers=self.headers, json=json)

    def delete(self, path):
        return self.world.client.delete(path, headers=self.headers)

    def create(self, task, contest=None, content=b"x = 1", filename="solution.py"):
        r = self.post("/submissions", {"task_id": task, "contest_id": contest, "filename": filename,
                                       "size_bytes": len(content), "sha256": hashlib.sha256(content).hexdigest()})
        if r.status_code == 200:
            self.world.bucket.files[r.json()["upload_url"].removeprefix("put:")] = content
        return r

    def submit(self, task, contest=None, content=b"x = 1"):
        """Create, upload and submit; returns the id. The test fails if any step is refused."""
        r = self.create(task, contest, content)
        assert r.status_code == 200, r.text
        done = self.post(f"/submissions/{r.json()['id']}/submit")
        assert done.status_code == 200, done.text
        return r.json()["id"]

    def practise(self, task, version=None, content=b"outputs"):
        r = self.post(f"/tasks/{task}/hidden-inputs-link")
        if r.status_code != 200:
            return r
        r = self.post(f"/tasks/{task}/predictions", {"version": version or r.json()["version"], "size_bytes": len(content),
                                                     "sha256": hashlib.sha256(content).hexdigest(), "wall_s": 3})
        if r.status_code != 200:
            return r
        self.world.bucket.files[r.json()["upload_url"].removeprefix("put:")] = content
        done = self.post(f"/submissions/{r.json()['id']}/submit")
        assert done.status_code == 200, done.text
        return r
