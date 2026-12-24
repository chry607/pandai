"""Demo data: people, published problems, contests in every state, a forum, months of use. Run by demo.py."""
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
# What some of them chose to be called, and say about themselves. The others show their names.
CHOSEN = {
    "Ana Reyes": ("ana_reyes", "Third year, BS Statistics. Trees before networks, always.", {"real_name": True, "accent": "lagoon"}),
    "Ben Cruz": ("benchmark", "I came for the free GPU.", {}),
    "Carla Santos": ("carla.s", None, {"real_name": True}),
    "Ella Navarro": ("ellanet", "Speech and Filipino NLP. Ask me about tokenizers.", {}),
    "Mika Tan": ("mika", None, {}),
    "Coach Rivera": ("rivera", "Sets the problems. Write in the forum, or find me at the lab on Fridays.", {"real_name": True}),
}
# The syllabus topics of each problem (web/lib/syllabus.ts), and how hard it is.
ABOUT = {
    "tabular-demo": (["ensembles", "validation-and-experimental-design"], "easy"),
    "jeepney-eta": (["linear-regression", "ensembles"], "medium"),
    "shapes-demo": (["image-classification", "convolutional-networks"], "medium"),
    "lost-in-the-fog": (["informed-and-heuristic-search", "intelligent-agents", "control-methods"], "hard"),
}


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

        done: list[int] = []
        if "tabular-demo" in tv:
            tab = tv["tabular-demo"]
            for week, title in enumerate(("Season opener", "Sprint 1", "Sprint 2")):  # rated, with a good or a bad day
                at = ago(days=36 - 8 * week, hours=3)
                done.append(contest(conn, title, at, 2, [tab], coach))
                for k in rng.sample(kids, 7 - week % 2):
                    form = skill[k] + rng.gauss(0, 0.14)
                    for j in range(rng.randint(2, 5)):
                        attempt(conn, k, tab, at + timedelta(minutes=10 + 20 * j + rng.uniform(0, 12)), form * (0.7 + 0.3 * min(1, j / 3)),
                                contest=done[-1])
            one = contest(conn, "Mock 1", ago(days=9, hours=2), 3, [tab], coach, description="First timed run of the season.")
            conn.execute("insert into contest_entries (contest_id, participant_id, official) values (%s, %s, false)", (one, kids[7]))
            for k in kids:
                for j in range(rng.randint(3, 8)):
                    attempt(conn, k, tab, ago(days=9, hours=2) + timedelta(minutes=12 + 20 * j + rng.uniform(0, 15)),
                            skill[k] * (0.55 + 0.45 * min(1, j / 4)), contest=one)
            two = contest(conn, "Team scrimmage", ago(days=5, hours=4), 3, [tab], coach, kind="team")
            for name, members in (("Isko Vision", kids[0:3]), ("Loss Function", kids[3:6])):
                t = team(conn, two, name, members)
                for j in range(6):
                    attempt(conn, members[j % 3], tab, ago(days=5, hours=4) + timedelta(minutes=15 + 24 * j),
                            max(skill[m] for m in members) * (0.7 + 0.05 * j), contest=two, team=t)
            done += [one, two]
        if fresh:
            live = contest(conn, "Mock 2", ago(minutes=75), 3, fresh, coach,
                           description="Two problems, three hours. Pick your two finals per problem before the end.")
            for k in kids[:7]:
                for t in fresh:
                    for j in range(rng.randint(1, 4)):
                        attempt(conn, k, t, ago(minutes=75) + timedelta(minutes=8 + 15 * j + rng.uniform(0, 12)),
                                skill[k] * (0.6 + 0.12 * j), contest=live)
            attempt(conn, coach, fresh[0], ago(minutes=40), 0.9, contest=live)  # out of competition, as setters are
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
            conn.execute("""update notifications n set at = c.finalized_at, read_at = case when c.end_at < now() - interval '6 days' then now() end
                            from contests c where c.id = %s and n.key = 'contest:' || c.id""", (cid,))

    with connect() as conn:
        for t in (tv.get("tabular-demo"),):
            for k in kids if t else ():
                conn.execute("insert into input_downloads (user_id, task_version_id, at) values (%s, %s, %s)", (k, t["id"], ago(days=4)))
                for j in range(rng.randint(1, 6)):
                    attempt(conn, k, t, ago(days=4) + timedelta(hours=9 * j + rng.uniform(0, 8)), skill[k] * (0.75 + 0.06 * j), kind="predictions")
        conn.execute("update task_versions set practice_opened_at = %s where task_id = 'tabular-demo'", (ago(days=4),))
        community(conn, coach, kids, done)
        usage(conn, boss)
    print("Demo data is in.")


def community(conn, coach: int, kids: list[int], contests_done: list[int]):
    """Names, friends, what the problems are about, a study plan, the forum."""
    ana, ben, carla, dario, ella, *_ = kids
    for name, (handle, bio, prefs) in CHOSEN.items():
        conn.execute("update users set handle = %s, bio = %s, prefs = %s where name = %s", (handle, bio, Jsonb(prefs), name))
    conn.execute("update users set link = 'https://github.com/chry607/pandai' where id = %s", (coach,))
    for a, b in ((ana, ben), (ana, ella), (ben, ana), (ben, carla), (carla, ana), (ella, ana)):
        conn.execute("insert into friends (user_id, friend_id) values (%s, %s)", (a, b))

    for task, (topics, difficulty) in ABOUT.items():
        conn.execute("update tasks set topics = %s, difficulty = %s where id = %s", (topics, difficulty, task))
    here = [t for t in ("tabular-demo", "lost-in-the-fog") if conn.execute("select 1 from tasks where id = %s", (t,)).fetchone()]
    if not here:
        return
    conn.execute("insert into problem_notes values (%s, %s, true, %s)",
                 (ana, here[0], "The dev split is easier than the hidden ones. Next: more folds, fewer leaves."))
    plan = conn.execute("""insert into plans (title, description, due_at, created_by, created_at) values (%s, %s, %s, %s, %s) returning id""",
                        ("Before the first real mock", "One table and one game. Aim for 100 on both, then write down what helped.",
                         NOW + timedelta(days=9), coach, ago(days=11))).fetchone()["id"]
    for i, t in enumerate(here):
        conn.execute("insert into plan_tasks values (%s, %s, %s)", (plan, t, i))

    def post(who, at, body, *, title=None, root=None, kind="discussion", task=None, contest=None, pinned=False, likes=()):
        pid = conn.execute("""insert into posts (root_id, user_id, kind, title, body, task_id, contest_id, pinned, created_at)
                              values (%s, %s, %s, %s, %s, %s, %s, %s, %s) returning id""",
                           (root, who, kind, title, body, task, contest, pinned, at)).fetchone()["id"]
        for k in likes:
            conn.execute("insert into post_likes values (%s, %s)", (pid, k))
        return pid

    news = post(coach, ago(days=20), """Mocks are on Saturdays at 13:00, and their problems open for practice right after.

1. Do the study plan **Before the first real mock**.
2. Register for each mock on its page, so I know how many to expect.
3. Write what you learned under the problem. Somebody else needs it.""", title="How the season works", kind="announcement", pinned=True, likes=kids[:5])
    conn.execute("select notify_people(%s, 'news', %s, 'How the season works', %s)", (kids, f"post:{news}", f"/forum/{news}"))
    conn.execute("update notifications set at = %s where key = %s", (ago(days=20), f"post:{news}"))
    if "tabular-demo" in here:
        post(coach, ago(days=8), """The columns `x1` to `x6` hold two real signals, and the rest is noise. A single tree finds them; the points are in *how* you validate.

```python
from sklearn.model_selection import StratifiedKFold, cross_val_score
from lightgbm import LGBMClassifier

model = LGBMClassifier(n_estimators=300, learning_rate=0.05, num_leaves=15, verbose=-1)
folds = StratifiedKFold(5, shuffle=True, random_state=0)
print(cross_val_score(model, X, y, cv=folds).mean())  # trust this, not the leaderboard
```

With $n$ rows, the accuracy moves by about $\\sqrt{p(1-p)/n}$ from luck alone. Differences smaller than that are nothing.""",
             title="Two signals and a lot of noise", kind="editorial", task="tabular-demo", likes=[ana, ben, ella])
        post(ana, ago(days=7), """I averaged five LightGBM models with different seeds, then set the threshold on out-of-fold predictions. The threshold alone gave me 6 points.

What didn't help: polynomial features, a bigger learning rate, sleeping less.""",
             title="99 points with five seeds and one threshold", kind="solution", task="tabular-demo", likes=[ben, carla, coach])
        q = post(ella, ago(days=3), """My cross-validation says 0.86 and the hidden validation says 0.81. I scale everything first, then split. Is that the problem?""",
                 title="Cross-validation is better than the hidden score", task="tabular-demo", likes=[dario])
        post(ben, ago(days=3) + timedelta(hours=2), "Yes, @ellanet: the scaler has seen the validation rows. Put it into a `Pipeline`, so it is fitted inside each fold.",
             root=q, likes=[ella, coach])
        post(ella, ago(days=2), "That was it. 0.82 and 0.81 now, thank you!", root=q)
    if len(contests_done) > 3:
        t = post(carla, ago(days=9) + timedelta(hours=3), "I spent an hour on features and ten minutes on validation. Next time the other way round. How was yours?",
                 title="Mock 1: what would you do differently?", contest=contests_done[3], likes=[ana])
        post(dario, ago(days=8), "Submit something simple in the first fifteen minutes. My first file failed, and I only noticed it at the end.", root=t, likes=[carla, ana, ben])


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
