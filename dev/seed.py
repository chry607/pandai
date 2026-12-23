"""Demo data: people, published problems, contests in every state, months of use. Run by demo.py."""
import json
import random
import sys
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from psycopg.types.json import Jsonb

import admin
import contests
import local_api as judge
import publish
from db import connect
from grader import taskpkg

rng = random.Random(7)
NOW = datetime.now(timezone.utc)
ago = lambda **kw: NOW - timedelta(**kw)  # noqa: E731
STUDENTS = ["Ana Reyes", "Ben Cruz", "Carla Santos", "Dario Lim", "Ella Navarro", "Paolo Garcia", "Mika Tan",
            "Jun Dela Cruz"]
PASSWORD = "practice-demo"


def person(conn, number: str, name: str, role: str) -> int:
    email = f"{number}@students.pandai.invalid"
    uid = conn.execute("insert into users (email, name, role, student_number, created_at) values (%s, %s, %s, %s, %s) returning id",
                       (email, name, role, number, ago(days=60))).fetchone()["id"]
    admin.create_auth_user(email, name, PASSWORD)
    return uid


def package(name: str) -> dict | None:
    """Publish tasks/<name> to the local judge. Its baseline and reference run once per version."""
    src = judge.ROOT / "tasks" / name
    if problems := taskpkg.check_package(src):
        print(f"  skipped {name}: {problems[0]}\n  (task data is never in git: run tasks/generators/, if you have them)")
        return None
    record = judge.JUDGE / name / f"{taskpkg.version(src)[:16]}.json"
    if record.exists():
        return json.loads(record.read_text())
    result = judge.publish(src)
    if not result["ok"]:
        sys.exit(f"{name} is not publishable: {result['problems']}")
    record.write_text(json.dumps(result))
    return result


def attempt(conn, who: int, tv: dict, at: datetime, skill: float, *, contest=None, team=None, kind="run"):
    """One graded submission: a score between the baseline and a bit past the reference, or a failure."""
    sid, spec = uuid.uuid4(), tv["spec"]
    verdict = rng.choices(["OK", "RE", "PE", "TLE"], [88, 6, 4, 2])[0]
    splits = {}
    for s in ("prevalidation", "validation", "test") if verdict == "OK" else ():
        if s == "test" and kind == "predictions" and tv["task_id"] != "tabular-demo":
            continue
        lo, hi = tv["min_by_split"][s], tv["sc_by_split"][s]
        splits[s] = {"verdict": "OK", "raw": lo + (hi - lo) * max(-0.1, skill + rng.gauss(0, 0.03)), "error": None}
    name = spec["entry"] if kind == "run" else "predictions.zip"
    key = f"submissions/{sid}/{name}" if kind == "run" else f"predictions/{sid}.zip"
    path = judge.BUCKET / key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("# demo submission\n")
    error = {"RE": "KeyError: 'x7'", "PE": "predict() must return a 1-D array, got shape (100, 2)"}.get(verdict)
    trace = ('Traceback (most recent call last):\n  File "solution.py", line 14, in predict\n'
             "    return model.predict(X[FEATURES + ['x7']])\nKeyError: 'x7'") if verdict == "RE" else None
    wall = spec["time_limit_s"] if verdict == "TLE" else rng.uniform(4, 90)
    conn.execute("""insert into submissions (id, user_id, team_id, task_id, task_version_id, contest_id, kind, filename, size_bytes,
                        sha256, r2_key, status, verdict, splits, error, traceback, wall_s, peak_mb, received_at, finished_at, est_cost_usd)
                    values (%s, %s, %s, %s, %s, %s, %s, %s, 18, %s, %s, 'done', %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                 (sid, who, team, tv["task_id"], tv["id"], contest, kind, name, sid.hex * 2, key, verdict, Jsonb(splits),
                  error, trace, wall, rng.uniform(180, 900), at, at + timedelta(seconds=wall + 20),
                  0.01 if kind == "run" else None))
    return str(sid)


def contest(conn, title, start, hours, tasks, by, *, freeze=True, kind="individual", description=None) -> int:
    end = start + timedelta(hours=hours)
    cid = conn.execute("""insert into contests (title, description, kind, start_at, end_at, freeze_at, created_by, cap_cpu, cap_gpu)
                          values (%s, %s, %s, %s, %s, %s, %s, 10, 6) returning id""",
                       (title, description, kind, start, end, end - timedelta(hours=1) if freeze else None, by)).fetchone()["id"]
    for i, tv in enumerate(tasks):
        conn.execute("insert into contest_tasks values (%s, %s, %s)", (cid, tv["id"], i))
    return cid


def team(conn, cid, name, members) -> int:
    tid = conn.execute("insert into contest_teams (contest_id, name) values (%s, %s) returning id", (cid, name)).fetchone()["id"]
    for m in members:
        conn.execute("insert into contest_team_members values (%s, %s, %s)", (cid, tid, m))
    return tid


def main():
    names = [t for t in ("tabular-demo", "jeepney-eta", "shapes-demo", "lost-in-the-fog") if (judge.ROOT / "tasks" / t).is_dir()]
    print("Grading each demo problem's baseline and reference (first time only) ...", flush=True)
    with ThreadPoolExecutor(3) as pool:
        packages = [p for p in pool.map(package, names) if p]

    with connect() as conn:
        boss = person(conn, "900000000", "Site admin", "admin")
        conn.execute("""update neon_auth."user" set role = 'admin' where email like '900000000@%'""")
        coach = person(conn, "900000001", "Coach Rivera", "coach")
        kids = [person(conn, f"20240000{i}", n, "student") for i, n in enumerate(STUDENTS, 1)]
        conn.execute("update users set must_set_password = false")

        for i, p in enumerate(packages):
            job = uuid.uuid4()
            conn.execute("""insert into publish_jobs (id, user_id, r2_key, size_bytes, status, created_at, finished_at)
                            values (%s, %s, 'x', %s, 'published', %s, %s)""",
                         (job, coach, 200_000 + 90_000 * i, ago(days=40 - 9 * i), ago(days=40 - 9 * i) + timedelta(minutes=3)))
            result = dict(p)
            publish._record_version(conn, result, coach)
            conn.execute("update publish_jobs set result = %s where id = %s", (Jsonb(result), job))
            conn.execute("update task_versions set published_at = %s where task_id = %s", (ago(days=40 - 9 * i), p["task"]))
        tv = {r["task_id"]: r for r in conn.execute("select * from task_versions").fetchall()}
        conn.execute("update tasks set open_at = %s, kit_public_at = %s where id = 'lost-in-the-fog'", (ago(days=12), ago(days=12)))
        fresh = [tv[t] for t in ("jeepney-eta", "shapes-demo") if t in tv]
        skill = dict(zip(kids, [0.93, 0.86, 0.78, 0.74, 0.62, 0.55, 0.41, 0.3], strict=True))

        done = []
        if "tabular-demo" in tv:
            tab = tv["tabular-demo"]
            one = contest(conn, "Mock 1", ago(days=9, hours=2), 3, [tab], coach, description="First timed run of the season.")
            for k in kids[:7]:
                for j in range(rng.randint(3, 8)):
                    attempt(conn, k, tab, ago(days=9, hours=2) + timedelta(minutes=12 + 20 * j + rng.uniform(0, 15)),
                            skill[k] * (0.55 + 0.45 * min(1, j / 4)), contest=one)
            two = contest(conn, "Team scrimmage", ago(days=5, hours=4), 3, [tab], coach, kind="team")
            for name, members in (("Isko Vision", kids[0:3]), ("Loss Function", kids[3:6])):
                t = team(conn, two, name, members)
                for j in range(6):
                    attempt(conn, members[j % 3], tab, ago(days=5, hours=4) + timedelta(minutes=15 + 24 * j),
                            max(skill[m] for m in members) * (0.7 + 0.05 * j), contest=two, team=t)
            done = [one, two]
        if fresh:
            live = contest(conn, "Mock 2", ago(minutes=75), 3, fresh, coach,
                           description="Two problems, three hours. Pick your two finals per problem before the end.")
            for k in kids[:7]:
                for t in fresh:
                    for j in range(rng.randint(1, 4)):
                        attempt(conn, k, t, ago(minutes=75) + timedelta(minutes=8 + 15 * j + rng.uniform(0, 12)),
                                skill[k] * (0.6 + 0.12 * j), contest=live)
            ask = lambda who, task, q, a, public, m: conn.execute(  # noqa: E731
                """insert into clarifications (contest_id, task_id, user_id, question, answer, public, asked_at, answered_at, answered_by)
                   values (%s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (live, task, who, q, a, public, ago(minutes=m), ago(minutes=m - 4) if a else None, coach if a else None))
            ask(coach, None, None, "The leaderboard freezes one hour before the end.", True, 74)
            ask(kids[1], fresh[0]["task_id"], "Is weekday 0 a Monday or a Sunday?", "Monday, as the statement's table says.", True, 52)
            ask(kids[3], fresh[-1]["task_id"], "May we use pretrained weights from torchvision?",
                "Only if they fit in the 10 MB file: the judge has no internet.", False, 31)
            ask(kids[4], None, "Does a runtime error count towards the cap?", None, False, 6)
            nxt = contest(conn, "Team mock", NOW.replace(minute=0, second=0, microsecond=0) + timedelta(days=2, hours=3), 6, fresh, coach,
                          kind="team", description="Teams of three, one shared quota and one result.")
            team(conn, nxt, "Isko Vision", kids[0:3])
            team(conn, nxt, "Loss Function", kids[3:6])
    for cid in done:
        with connect() as conn:
            contests.finalize_if_due(conn, cid)
            conn.execute("update contests set finalized_at = end_at + interval '5 minutes' where id = %s", (cid,))

    with connect() as conn:
        for t in (tv.get("tabular-demo"),):
            for k in kids if t else ():
                conn.execute("insert into input_downloads (user_id, task_version_id, at) values (%s, %s, %s)", (k, t["id"], ago(days=4)))
                for j in range(rng.randint(1, 6)):
                    attempt(conn, k, t, ago(days=4) + timedelta(hours=9 * j + rng.uniform(0, 8)), skill[k] * (0.75 + 0.06 * j), kind="predictions")
        conn.execute("update task_versions set practice_opened_at = %s where task_id = 'tabular-demo'", (ago(days=4),))
        usage(conn, boss)
    print("Demo data is in.")


def usage(conn, boss):
    """What the admin dashboard charts: visits, sign-ins, Modal cost, storage."""
    pages = ["/", "/problems", "/problems/tabular-demo", "/problems/lost-in-the-fog", "/contests", "/contests/1", "/contests/3",
             "/contests/3/leaderboard", "/tokens"]
    for d in range(30):
        busy = 2.2 if d in (0, 5, 9) else 1
        for _ in range(int(rng.uniform(14, 34) * busy)):
            at = ago(days=d, hours=rng.uniform(0, 14))
            conn.execute("insert into page_views (at, path, referrer_host, country, device, visitor) values (%s, %s, %s, 'PH', %s, %s)",
                         (at, rng.choices(pages, [6, 8, 7, 4, 6, 3, 5, 5, 1])[0], rng.choice([None, None, "m.me", "github.com"]),
                          rng.choices(["desktop", "mobile", "tablet"], [70, 26, 4])[0], f"{at.date()}-{rng.randint(1, 11)}"))
        for _ in range(rng.randint(2, 9)):
            ok = rng.random() < 0.87
            conn.execute("insert into sign_in_attempts (at, student_number, ok, reason) values (%s, %s, %s, %s)",
                         (ago(days=d, hours=rng.uniform(0, 14)), f"20240000{rng.randint(1, 8)}", ok, None if ok else "wrong_password"))
        for h in rng.sample(range(24), int(4 * busy)):
            cost = rng.uniform(0.004, 0.09) * busy
            conn.execute("""insert into modal_usage (interval_start, object_id, app, environment, cost, cost_by_resource)
                            values (date_trunc('hour', %s::timestamptz), 'ap-demo', 'icaic-grader', 'main', %s, %s) on conflict do nothing""",
                         (ago(days=d, hours=h), cost, Jsonb({"cpu": str(cost * 0.5), "memory": str(cost * 0.2), "gpu_t4": str(cost * 0.3)})))
        conn.execute("insert into db_snapshots (day, size_bytes) values (%s, %s) on conflict do nothing", (ago(days=d).date(), 9_800_000 - 41_000 * d))
        conn.execute("insert into r2_operations (day, class_a, class_b) values (%s, %s, %s)", (ago(days=d).date(), rng.randint(20, 260), rng.randint(60, 900)))
    conn.execute("""insert into modal_billing (cycle, metered_cost, billed_cost, breakdown)
                    select date_trunc('month', now() at time zone 'UTC')::date, coalesce(sum(cost), 0), 0,
                           jsonb_build_object('cpu', (coalesce(sum(cost), 0) * 0.5)::text, 'memory', (coalesce(sum(cost), 0) * 0.2)::text,
                                              'gpu_t4', (coalesce(sum(cost), 0) * 0.3)::text)
                    from modal_usage where interval_start >= date_trunc('month', now())""")
    for r in conn.execute("select task_id, version from task_versions").fetchall():
        for volume, size in (("icaic-task-inputs", 400_000), ("icaic-task-labels", 60_000)):
            conn.execute("insert into storage_areas (source, area, bytes, objects) values ('volume', %s, %s, 9)",
                         (f"{volume}/{r['task_id']}/{r['version']}", rng.randint(size, size * 9)))
        if r["task_id"] == "tabular-demo":
            conn.execute("insert into storage_areas (source, area, bytes, objects) values ('r2', %s, 310000, 1)", (f"inputs/{r['task_id']}/{r['version']}",))
    for area, size, n in (("submissions", 1_900_000, 96), ("predictions", 5_200_000, 31), ("task-packages", 0, 0)):
        conn.execute("insert into storage_areas (source, area, bytes, objects) values ('r2', %s, %s, %s)", (area, size, n))


if __name__ == "__main__":
    main()
