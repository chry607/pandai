"""Submissions: the file goes to private R2, then the judge on Modal scores it.

    POST /submissions                      {task_id, contest_id?, filename, size_bytes, sha256}
                                           → {id, upload_url, headers, left}; the client PUTs the file
    POST /submissions/{id}/submit          → grading starts, or waits (queued) while the budget is used up
    GET  /submissions                      → the caller's latest, newest first
    GET  /submissions/{id}                 → status and result; records it once Modal is done
    GET  /submissions/{id}/file            → a short-lived download link
    POST /admin/submissions/{id}/rejudge   → score the same file again

Two kinds share this path. `run` is a solution file, graded in a sandbox: only during a contest
that is running (checked here, on the server's clock), or by a problem setter testing. `predictions`
is a practice run on the student's own machine (tasks.py creates it): the solution with its outputs,
or, in an interactive problem, the solution with the score that machine gave it (splits.dev).
"""
import hashlib
import math
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

import dispatch
import quotas
import storage
from auth import current_user, require_role
from db import get_conn

router = APIRouter()
FILE_TYPE = "application/octet-stream"

# A contest pins its problems until it ends, whatever was opened before.
IN_OPEN_CONTEST = """exists (select 1 from contest_tasks ct join task_versions v on v.id = ct.task_version_id
                             join contests c on c.id = ct.contest_id where v.task_id = t.id and c.end_at > now())"""


class NewSubmission(BaseModel):
    task_id: str
    contest_id: int | None = None
    filename: str = Field(max_length=200)
    size_bytes: int = Field(gt=0)
    sha256: str = Field(pattern="^[0-9a-f]{64}$")


def is_setter(user: dict) -> bool:
    return user["role"] in ("coach", "admin")


def test_shown(conn, task_id: str, spec: dict, contest_id: int | None) -> bool:
    """Whether students may see test scores (task.yaml test_visibility). after_date: once that
    contest is final. Practice shows them once any contest with the problem is."""
    visibility = spec.get("test_visibility", "after_date")
    if visibility != "after_date":
        return visibility == "after_submission"
    return conn.execute("""select exists (
        select 1 from contests c join contest_tasks ct on ct.contest_id = c.id
        join task_versions v on v.id = ct.task_version_id
        where v.task_id = %s and c.finalized_at is not null and (%s::bigint is null or c.id = %s)) as yes""",
        (task_id, contest_id, contest_id)).fetchone()["yes"]


def practice_splits(conn, task_id: str, spec: dict) -> list[str]:
    """What practice is scored on. While test scores are hidden, the test inputs never leave the judge."""
    return ["prevalidation", "validation"] + (["test"] if test_shown(conn, task_id, spec, None) else [])


def team_of(conn, contest_id: int, user_id: int) -> int | None:
    row = conn.execute("select team_id from contest_team_members where contest_id = %s and user_id = %s",
                       (contest_id, user_id)).fetchone()
    return row and row["team_id"]


def current_version(conn, task_id: str) -> dict:
    tv = conn.execute("""select v.id, v.version, v.spec from tasks t
                         join task_versions v on v.id = t.current_version_id where t.id = %s""",
                      (task_id,)).fetchone()
    if tv is None:
        raise HTTPException(404, f"no published problem {task_id!r}")
    return tv


def running_contest(conn, task_id: str) -> int | None:
    """The contest a student means when they name only the problem."""
    rows = conn.execute("""select c.id from contests c join contest_tasks ct on ct.contest_id = c.id
                           join task_versions v on v.id = ct.task_version_id
                           where v.task_id = %s and c.start_at <= now() and c.end_at > now() order by c.id""",
                        (task_id,)).fetchall()
    if len(rows) > 1:
        raise HTTPException(409, f"{task_id} is in contests {' and '.join(str(r['id']) for r in rows)} right now; "
                                 "say which: --contest <number>")
    return rows[0]["id"] if rows else None


def _contest_entry(conn, user: dict, task_id: str, contest_id: int) -> tuple[dict, int | None]:
    """(the version the contest pinned, the caller's team), or a refusal."""
    c = conn.execute("""select kind, start_at <= now() as started, end_at > now() as open
                        from contests where id = %s""", (contest_id,)).fetchone()
    if c is None:
        raise HTTPException(404, "no such contest")
    if not c["started"]:
        raise HTTPException(409, "the contest has not started")
    if not c["open"]:
        raise HTTPException(409, "the contest is over")
    tv = conn.execute("""select v.id, v.version, v.spec from contest_tasks ct
                         join task_versions v on v.id = ct.task_version_id
                         where ct.contest_id = %s and v.task_id = %s""", (contest_id, task_id)).fetchone()
    if tv is None:
        raise HTTPException(404, f"{task_id!r} is not a problem of this contest")
    team = team_of(conn, contest_id, user["id"]) if c["kind"] == "team" else None
    if c["kind"] == "team" and team is None:
        raise HTTPException(403, "this is a team contest and you are not on a team in it")
    if conn.execute("select 1 from contest_disqualified where contest_id = %s and participant_id = %s",
                    (contest_id, team or user["id"])).fetchone():
        raise HTTPException(403, "you were disqualified from this contest")
    return tv, team


def check_rate(conn, user: dict):
    n = conn.execute("""select count(*) as n from submissions where user_id = %s
                        and received_at > now() - interval '10 minutes'""", (user["id"],)).fetchone()["n"]
    if n >= quotas.MAX_NEW_PER_10_MIN:
        raise HTTPException(429, "that is a lot of submissions in a short time; wait a few minutes")


def cap_of(contest: dict, spec: dict) -> int:
    """How many submissions for this problem count, per participant."""
    return contest["cap_gpu"] if spec.get("gpu") else contest["cap_cpu"]


def virtual_mock(conn, user_id: int, tv: dict) -> dict | None:
    """The virtual mock (a replay in the database) this person is in right now that has this problem."""
    return conn.execute("""select c.title, c.cap_cpu, c.cap_gpu, r.started_at from replays r
                           join contests c on c.id = r.contest_id join contest_tasks ct on ct.contest_id = c.id
                           where r.user_id = %s and ct.task_version_id = %s
                             and r.started_at + (c.end_at - c.start_at) > now()
                           order by r.started_at desc limit 1""", (user_id, tv["id"])).fetchone()


def check_limits(conn, user: dict, tv: dict, contest_id: int | None, team: int | None, sha256: str,
                 virtual: dict | None = None) -> int | None:
    """The limits on one more submission: being graded at once, duplicates, the participant's cap.
    Returns how many are left after it (None: no cap). In a virtual mock nothing is refused: past its
    cap (then this is negative) a run is plain practice. Checked before the upload, for a quick
    answer, and again when it is submitted, which is what counts. The locks last until the
    transaction ends, so parallel requests can't both take the last one."""
    conn.execute("select pg_advisory_xact_lock(1, %s::int)", (user["id"],))
    if team:
        conn.execute("select pg_advisory_xact_lock(2, %s::int)", (team,))
    pending = conn.execute("""select count(*) as n from submissions where user_id = %s and kind = 'run'
                              and status in ('queued', 'running')""", (user["id"],)).fetchone()["n"]
    if pending >= quotas.MAX_RUNNING:
        raise HTTPException(409, f"you have {pending} submissions being graded; wait for one to finish")
    same = """from submissions where coalesce(team_id, user_id) = %s and task_version_id = %s
              and contest_id is not distinct from %s and counted and status <> 'uploading'
              and received_at >= coalesce(%s, '-infinity'::timestamptz)"""
    # What somebody practised with before their virtual mock can be sent again in it.
    args = (team or user["id"], tv["id"], contest_id, virtual and virtual["started_at"])
    if conn.execute("select 1 " + same + " and sha256 = %s", (*args, sha256)).fetchone():
        raise HTTPException(409, "you've already submitted this solution")
    if contest_id is not None:
        c = conn.execute("select cap_cpu, cap_gpu from contests where id = %s", (contest_id,)).fetchone()
        cap = cap_of(c, tv["spec"])
    elif virtual:
        cap = cap_of(virtual, tv["spec"])
    else:  # practice, or a setter testing the problem
        return None
    used = conn.execute("select count(*) as n " + same, args).fetchone()["n"]
    if used >= cap and not virtual:
        raise HTTPException(409, f"{'your team has' if team else 'you have'} used all {cap} submissions for this problem")
    return cap - used - 1


@router.post("/submissions")
def create(req: NewSubmission, user=Depends(current_user), conn=Depends(get_conn)):
    contest_id = req.contest_id
    if contest_id is None and not is_setter(user):
        contest_id = running_contest(conn, req.task_id)
    if contest_id is not None:
        tv, team = _contest_entry(conn, user, req.task_id, contest_id)
    elif is_setter(user):  # testing a problem before students see it
        tv, team = current_version(conn, req.task_id), None
        if virtual_mock(conn, user["id"], tv):  # nobody's code runs on the judge in one
            raise HTTPException(409, "your virtual mock is on: `pandai submit` runs your solution on your own computer")
    else:  # `pandai submit` practises by itself where that is possible, since Dec 24, 2026
        old = conn.execute(f"select 1 from tasks t where id = %s and open_at is not null and not {IN_OPEN_CONTEST}",
                           (req.task_id,)).fetchone()
        raise HTTPException(409, "no contest with this problem is running" + (
            ". To practise, install the newest pandai (website: Command line), then run `pandai submit` again" if old
            else ", and it isn't open for practice yet"))
    spec = tv["spec"]
    entry = spec["entry"]
    ext = entry[entry.rindex("."):]
    if not req.filename.lower().endswith(ext):
        raise HTTPException(400, f"submit one {ext} file; it is graded as {entry}")
    if req.size_bytes > spec.get("size_limit_mb", 10) * 2**20:
        raise HTTPException(413, f"the file is larger than this problem's {spec.get('size_limit_mb', 10)} MB limit")

    check_rate(conn, user)
    left = check_limits(conn, user, tv, contest_id, team, req.sha256,
                        None if contest_id is not None else virtual_mock(conn, user["id"], tv))
    sid = uuid.uuid4()
    key = f"submissions/{sid}/{entry}"
    conn.execute("""insert into submissions (id, user_id, team_id, task_id, task_version_id, contest_id, kind,
                        filename, size_bytes, sha256, r2_key, status)
                    values (%s, %s, %s, %s, %s, %s, 'run', %s, %s, %s, %s, 'uploading')""",
                 (sid, user["id"], team, req.task_id, tv["id"], contest_id, entry, req.size_bytes,
                  req.sha256, key))
    return {"id": str(sid), "upload_url": storage.presign_put(key, req.size_bytes, FILE_TYPE, expires=900),
            "headers": {"Content-Type": FILE_TYPE}, "left": None if left is None else max(0, left),
            "contest_id": contest_id}


def _row(conn, sid: uuid.UUID, user: dict, lock=False) -> dict:
    """A submission its author, their team or a setter asks for; to everyone else it does not exist."""
    row = conn.execute("select * from submissions where id = %s" + (" for update" if lock else ""),
                       (sid,)).fetchone()
    if row is None or not (is_setter(user) or row["user_id"] == user["id"] or (
            row["team_id"] and team_of(conn, row["contest_id"], user["id"]) == row["team_id"])):
        raise HTTPException(404, "no such submission")
    return row


@router.post("/submissions/{sid}/submit")
def submit(sid: uuid.UUID, user=Depends(current_user), conn=Depends(get_conn)):
    sub = _row(conn, sid, user, lock=True)
    if sub["user_id"] != user["id"]:
        raise HTTPException(404, "no such submission")
    if sub["status"] != "uploading":
        raise HTTPException(409, f"this submission is already {sub['status']}")
    # It was created while the contest ran; the upload itself may finish just after the end.
    if sub["contest_id"] and not conn.execute(
            "select end_at + interval '2 minutes' > now() as ok from contests where id = %s",
            (sub["contest_id"],)).fetchone()["ok"]:
        raise HTTPException(409, "the contest is over")
    if storage.size_of(sub["r2_key"]) != sub["size_bytes"]:
        raise HTTPException(409, "the upload is missing or incomplete; submit again")
    tv = conn.execute("select id, spec from task_versions where id = %s", (sub["task_version_id"],)).fetchone()
    left = check_limits(conn, user, tv, sub["contest_id"], sub["team_id"], sub["sha256"],
                        None if sub["contest_id"] else virtual_mock(conn, user["id"], tv))
    conn.execute("update submissions set received_at = now() where id = %s", (sid,))
    if sub["splits"]:  # it came with its score: nothing for the judge to do
        sub = conn.execute("""update submissions set status = 'done', verdict = 'OK', finished_at = now()
                              where id = %s returning *""", (sid,)).fetchone()
    else:
        sub = start(conn, sub)
        dispatch.wake.set()
    return {"id": str(sid), "status": sub["status"], "left": left}


def start(conn, sub: dict) -> dict:
    """Hand a stored submission to the judge. It waits as `queued` while mock grading is paused for
    the budget or Modal does not answer; the ticker tries again."""
    tv = conn.execute("select version, spec from task_versions where id = %s", (sub["task_version_id"],)).fetchone()
    call_id, retry_at, cost = None, None, None
    try:
        if sub["kind"] == "predictions":
            call_id = dispatch.spawn("score_predictions", sub["task_id"], tv["version"],
                                     practice_splits(conn, sub["task_id"], tv["spec"]),
                                     storage.presign_get(sub["r2_key"], expires=3600), sub["sha256"])
        elif not dispatch.paused(conn):
            data = storage.read(sub["r2_key"])
            if hashlib.sha256(data).hexdigest() != sub["sha256"]:
                raise HTTPException(409, "the upload does not match what was announced; submit again")
            call_id = dispatch.spawn("grade", sub["task_id"], tv["version"], {sub["filename"]: data})
            cost = quotas.run_cost(tv["spec"], tv["spec"]["time_limit_s"])  # at most; the real time replaces it
    except dispatch.JudgeDown:
        retry_at = datetime.now(timezone.utc) + timedelta(minutes=2)
    return conn.execute(
        """update submissions set status = %s, modal_call_id = %s, retry_at = %s, est_cost_usd = %s
           where id = %s returning *""",
        ("running" if call_id else "queued", call_id, retry_at, cost, sub["id"])).fetchone()


def finish_if_done(conn, sub: dict) -> dict:
    """Records Modal's result once the call has finished; otherwise changes nothing."""
    if sub["status"] != "running" or not sub["modal_call_id"]:
        return sub
    try:
        r = dispatch.result(sub["modal_call_id"])
    except dispatch.JudgeFailed as exc:
        r = {"verdict": "Crash", "error": f"the judge failed: {exc}"}
    if r is dispatch.RUNNING:
        return sub
    if r["verdict"] == "Crash" and "spend_limit" in (r.get("error") or ""):
        # Modal's own budget stopped it before our guard did. Not the student's problem: wait.
        return conn.execute("""update submissions set status = 'queued', modal_call_id = null, est_cost_usd = null,
                                   retry_at = now() + interval '30 minutes'
                               where id = %s and status = 'running' returning *""", (sub["id"],)).fetchone() or sub
    splits = r.get("splits") or {}
    verdict, error = r["verdict"], r.get("error")
    if splits:
        # The verdict everyone sees covers what everyone may see. A failure on the hidden test split
        # alone shows only in that split's own row.
        bad = [s for s, x in splits.items() if s != "test" and x["verdict"] != "OK"]
        verdict = splits[bad[0]]["verdict"] if bad else "OK"
        error = "; ".join(f"{s}: {splits[s]['error']}" for s in bad) or None
    spec = conn.execute("select spec from task_versions where id = %s", (sub["task_version_id"],)).fetchone()["spec"]
    return conn.execute(
        """update submissions set status = 'done', verdict = %s, splits = %s, error = %s, traceback = %s,
               wall_s = coalesce(%s, wall_s), peak_mb = coalesce(%s, peak_mb), counted = %s, finished_at = now(),
               est_cost_usd = case when kind = 'run' then %s end
           where id = %s and status = 'running' returning *""",
        (verdict, Jsonb(splits), error, r.get("traceback"), r.get("wall_s"), r.get("peak_rss_mb"),
         verdict != "Crash", quotas.run_cost(spec, r.get("wall_s") or 0) * r.get("attempts", 1),
         sub["id"])).fetchone() or sub


def view(conn, sub: dict, user: dict) -> dict:
    """What the caller may see. Setters: everything. Students: their own, without hidden test
    scores, and with error messages from prevalidation only. One process holds every split's
    inputs, so a student's own exception could carry hidden data: it is cut short."""
    out = {k: sub[k] for k in ("kind", "status", "verdict", "error", "traceback", "wall_s", "peak_mb",
                               "counted", "task_id", "contest_id", "filename")}
    out |= {"id": str(sub["id"]), "received_at": sub["received_at"].isoformat(),
            "splits": dict(sub["splits"] or {})}
    if is_setter(user):
        return out
    spec = conn.execute("select spec from task_versions where id = %s", (sub["task_version_id"],)).fetchone()["spec"]
    return redact(out, test_shown(conn, sub["task_id"], spec, sub["contest_id"]))


def redact(out: dict, test_shown: bool) -> dict:
    """The website applies the same rules: web/lib/play.ts redact()."""
    splits = {s: x if s == "prevalidation" else x | {"error": None} for s, x in out["splits"].items()
              if s != "test" or test_shown}
    error = (splits.get("prevalidation") or {}).get("error") if splits else out["error"]
    trace = out["traceback"]
    out = out | {"splits": splits, "error": error and error[:300], "traceback": trace and trace[-2500:]}
    if out["kind"] == "run" and "validation" in splits:  # exact only for a run that never got there
        for key, step in (("wall_s", 10), ("peak_mb", 256)):
            out[key] = out[key] and math.ceil(out[key] / step) * step
    return out


@router.get("/submissions")
def mine(task_id: str | None = None, contest_id: int | None = None, limit: int = Query(default=20, ge=1, le=100),
         user=Depends(current_user), conn=Depends(get_conn)):
    rows = conn.execute("""select * from submissions where user_id = %(me)s and status <> 'uploading'
                             and (%(task)s::text is null or task_id = %(task)s)
                             and (%(contest)s::bigint is null or contest_id = %(contest)s)
                           order by received_at desc limit %(limit)s""",
                        {"me": user["id"], "task": task_id, "contest": contest_id, "limit": limit}).fetchall()
    return {"submissions": [view(conn, finish_if_done(conn, r), user) for r in rows]}


@router.get("/submissions/{sid}")
def status(sid: uuid.UUID, user=Depends(current_user), conn=Depends(get_conn)):
    sub = finish_if_done(conn, _row(conn, sid, user, lock=True))
    return view(conn, sub, user)


@router.get("/submissions/{sid}/file")
def file(sid: uuid.UUID, user=Depends(current_user), conn=Depends(get_conn)):
    """A short-lived download link for the submitted file (its author, their team and setters)."""
    sub = _row(conn, sid, user)
    if sub["status"] == "uploading":
        raise HTTPException(404, "this submission was never uploaded")
    name = f"{sub['task_id']}-{str(sid)[:8]}-{sub['filename']}"
    return {"url": storage.presign_get(sub["r2_key"], expires=900, filename=name)}


@router.post("/admin/submissions/{sid}/rejudge")
def rejudge(sid: uuid.UUID, user=Depends(require_role("coach", "admin")), conn=Depends(get_conn)):
    """Score the stored file again, e.g. after a grader fix or a platform failure. It keeps its place
    in time. A finalized contest is reopened: the ticker finalizes it again with the new result."""
    sub = _row(conn, sid, user, lock=True)
    if sub["status"] != "done":
        raise HTTPException(409, "it is still being graded" if sub["status"] != "uploading" else "it was never uploaded")
    if "dev" in (sub["splits"] or {}):
        raise HTTPException(409, "it was scored on the student's own computer; the judge has nothing to score")
    if storage.size_of(sub["r2_key"]) != sub["size_bytes"]:
        raise HTTPException(409, "the submitted file is no longer stored")
    if sub["contest_id"]:
        conn.execute("update contests set finalized_at = null where id = %s", (sub["contest_id"],))
        conn.execute("delete from selections where contest_id = %s and auto", (sub["contest_id"],))
    conn.execute("""update submissions set verdict = null, splits = null, error = null, traceback = null,
                        finished_at = null where id = %s""", (sid,))
    sub = start(conn, sub)
    dispatch.wake.set()
    return {"id": str(sid), "status": sub["status"]}
