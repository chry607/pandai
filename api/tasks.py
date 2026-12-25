"""Problems as students use them: the kit, practice, the practice leaderboard.

    GET  /tasks                            published problems the caller can practise
    GET  /tasks/{id}[?contest=n]           the version to work on (during a contest: the one it
                                           pinned) and where its kit is
    POST /tasks/{id}/hidden-inputs-link    practice, step 1: a 15-minute link to the hidden inputs
    POST /tasks/{id}/predictions           practice, step 2: an upload slot for the solution and its
                                           outputs (then POST /submissions/{sid}/submit scores them)
    GET  /tasks/{id}/leaderboard           best score per person, on the hidden test data once it may be shown
    POST /admin/tasks/{id}/open            show a problem to students and make its kit public

Practice never runs student code here or on Modal. `pandai submit` downloads the hidden inputs, deletes
them once they are read, runs the solution on the student's machine and uploads it with its outputs.
Labels never leave Modal, and the test inputs do not either while test scores are hidden
(submissions.test_shown). In an interactive problem the hidden data is the answer, so step 1 refuses:
the student's machine scores it on the public dev split, and step 2 takes the solution and that score.
"""
import uuid

from fastapi import APIRouter, Depends, HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

import dispatch
import quotas
import scoring
import storage
from auth import current_user, require_role
from db import get_conn
from submissions import (
    FILE_TYPE,
    IN_OPEN_CONTEST,
    check_limits,
    check_rate,
    current_version,
    is_setter,
    practice_splits,
    running_contest,
    test_shown,
    virtual_mock,
)

router = APIRouter()
ZIP_TYPE = "application/zip"


@router.get("/tasks")
def tasks(user=Depends(current_user), conn=Depends(get_conn)):
    rows = conn.execute(f"""select t.id, t.title, v.version, v.spec from tasks t
                            join task_versions v on v.id = t.current_version_id
                            where %s or (t.open_at is not null and not {IN_OPEN_CONTEST})
                            order by t.title""", (is_setter(user),)).fetchall()
    return {"tasks": [{"id": r["id"], "title": r["title"], "version": r["version"], "entry": r["spec"]["entry"],
                       "gpu": r["spec"]["gpu"], "interactive": r["spec"].get("interactive", False)} for r in rows]}


def ensure_kit_public(conn, task_id: str):
    """The first time a problem is opened, or its contest starts, its Hugging Face repo goes public."""
    t = conn.execute("select kit_public_at from tasks where id = %s for update", (task_id,)).fetchone()
    if t["kit_public_at"] is None:
        dispatch.call("release_kit", task_id)
        conn.execute("update tasks set kit_public_at = now() where id = %s", (task_id,))


@router.get("/tasks/{task_id}")
def task(task_id: str, contest: int | None = None, user=Depends(current_user), conn=Depends(get_conn)):
    if contest is None and not is_setter(user):
        contest = running_contest(conn, task_id)
    if contest is None:
        r = conn.execute(f"""select t.title, t.kit_public_at, t.open_at is not null and not {IN_OPEN_CONTEST} as shown, v.*
                             from tasks t join task_versions v on v.id = t.current_version_id
                             where t.id = %s""", (task_id,)).fetchone()
    else:
        r = conn.execute("""select t.title, t.kit_public_at, c.start_at <= now() as shown, v.* from contest_tasks ct
                            join contests c on c.id = ct.contest_id
                            join task_versions v on v.id = ct.task_version_id join tasks t on t.id = v.task_id
                            where ct.contest_id = %s and v.task_id = %s""", (contest, task_id)).fetchone()
    if r is None or not (r["shown"] or is_setter(user)):
        raise HTTPException(404, f"no problem {task_id!r}" + (" in this contest" if contest else " to practise"))
    if r["shown"]:
        ensure_kit_public(conn, task_id)
    elif r["kit_public_at"] is None:  # a setter looking early: Hugging Face would refuse the download
        raise HTTPException(409, "this kit is private until the problem opens or its contest starts; "
                                 "make one from the task folder with `pandai task kit <folder>`")
    return {"id": task_id, "title": r["title"], "version": r["version"], "spec": r["spec"],
            "contest_id": contest, "hf_repo": r["hf_repo"], "hf_revision": r["hf_revision"],
            "kit_zip": kit_url(r["hf_repo"], r["hf_revision"]) if r["kit_zip"] else None}


def kit_url(repo: str, revision: str) -> str:
    return f"https://huggingface.co/datasets/{repo}/resolve/{revision}/kit.zip"


def _practice_version(conn, user: dict, task_id: str) -> dict:
    """The version students practise on, or why this problem can't be practised here."""
    tv = current_version(conn, task_id)
    t = conn.execute(f"select open_at is not null as opened, {IN_OPEN_CONTEST} as busy from tasks t where id = %s",
                     (task_id,)).fetchone()
    if t["busy"]:
        raise HTTPException(409, "this problem is in a contest that has not ended yet")
    if not (t["opened"] or is_setter(user)):
        raise HTTPException(404, f"no published problem {task_id!r}")
    return tv


def _use_up(conn, user: dict, tv_id: int):
    """A student practises on this version, so no contest can have the problem any more (schema.sql,
    contest_task_is_fresh). Setters have the hidden data already: their tests don't use it up."""
    if not is_setter(user):
        conn.execute("""update task_versions set practice_opened_at = now()
                        where id = %s and practice_opened_at is null""", (tv_id,))


@router.post("/tasks/{task_id}/hidden-inputs-link")
def hidden_inputs_link(task_id: str, user=Depends(current_user), conn=Depends(get_conn)):
    tv = _practice_version(conn, user, task_id)
    if tv["spec"].get("interactive"):  # only a CLI from before Dec 24, 2026 asks
        raise HTTPException(409, "in this problem the hidden data is the answer, so it is scored on your own computer. "
                                 "Install the newest pandai (website: Command line), then run `pandai submit`")
    splits = practice_splits(conn, task_id, tv["spec"])
    key = f"inputs/{task_id}/{tv['version']}/{'-'.join(splits)}.zip"
    if storage.size_of(key) is None:
        # Made on the first request, so a problem kept for a contest never has its inputs in R2.
        dispatch.call("export_inputs", task_id, tv["version"], splits, storage.presign_put(key, None, ZIP_TYPE))
        # That took a while. A contest being saved with this problem holds the row's lock: wait
        # for it, then look again.
    conn.execute("select 1 from tasks where id = %s for share", (task_id,))
    if _practice_version(conn, user, task_id)["id"] != tv["id"]:
        raise HTTPException(409, "a new version of this problem was just published; run it again")
    _use_up(conn, user, tv["id"])
    conn.execute("insert into input_downloads (user_id, task_version_id) values (%s, %s)", (user["id"], tv["id"]))
    return {"version": tv["version"], "splits": splits, "url": storage.presign_get(key, expires=900)}


class Predictions(BaseModel):
    version: str = Field(pattern="^[0-9a-f]{16}$")
    size_bytes: int = Field(gt=0, le=quotas.MAX_PREDICTIONS_BYTES)
    sha256: str = Field(pattern="^[0-9a-f]{64}$")
    wall_s: float | None = Field(default=None, ge=0, lt=1e7)    # what the student's machine measured,
    peak_mb: float | None = Field(default=None, ge=0, lt=1e7)   # for information only
    dev_score: float | None = Field(default=None, allow_inf_nan=False)   # and, in an interactive problem, scored


@router.post("/tasks/{task_id}/predictions")
def predictions(task_id: str, req: Predictions, user=Depends(current_user), conn=Depends(get_conn)):
    conn.execute("select 1 from tasks where id = %s for share", (task_id,))  # a contest being saved with it goes first
    _practice_version(conn, user, task_id)
    # Scored against the version whose inputs this person downloaded, even if a newer one came out since.
    tv = conn.execute("""select v.id, v.spec, exists (select 1 from input_downloads d where d.task_version_id = v.id
                             and d.user_id = %s) as downloaded
                         from task_versions v where v.task_id = %s and v.version = %s""",
                      (user["id"], task_id, req.version)).fetchone()
    interactive = bool(tv and tv["spec"].get("interactive"))
    if tv is None or not (interactive or tv["downloaded"]) or interactive != (req.dev_score is not None):
        raise HTTPException(409, "this was not made with this problem's inputs; run `pandai submit` in its folder")
    sid = uuid.uuid4()
    name, key, kind, splits = "predictions.zip", f"predictions/{sid}.zip", ZIP_TYPE, None
    if interactive:
        limit = tv["spec"].get("size_limit_mb", 10)
        if req.size_bytes > limit * 2**20:
            raise HTTPException(413, f"the file is larger than this problem's {limit} MB limit")
        name, kind = tv["spec"]["entry"], FILE_TYPE
        key, splits = f"submissions/{sid}/{name}", Jsonb({"dev": {"verdict": "OK", "raw": req.dev_score, "error": None}})
    check_rate(conn, user)
    virtual = virtual_mock(conn, user["id"], tv)
    left = check_limits(conn, user, tv, None, None, req.sha256, virtual)
    note = virtual and f"Your virtual mock of {virtual['title']}: " + (
        f"{left} submission{'s' * (left != 1)} left for this problem." if left >= 0 else
        "you had used all your submissions for this problem, so this one is practice only.")
    _use_up(conn, user, tv["id"])
    conn.execute("""insert into submissions (id, user_id, task_id, task_version_id, kind, filename, size_bytes,
                        sha256, r2_key, status, splits, wall_s, peak_mb)
                    values (%s, %s, %s, %s, 'predictions', %s, %s, %s, %s, 'uploading', %s, %s, %s)""",
                 (sid, user["id"], task_id, tv["id"], name, req.size_bytes, req.sha256, key, splits, req.wall_s, req.peak_mb))
    return {"id": str(sid), "upload_url": storage.presign_put(key, req.size_bytes, kind, expires=900),
            "headers": {"Content-Type": kind}, "left": left, "note": note}


@router.get("/tasks/{task_id}/leaderboard")
def leaderboard(task_id: str, user=Depends(current_user), conn=Depends(get_conn)):
    t = conn.execute("""select v.id as tv, v.spec, v.min_by_split, v.sc_by_split from tasks t
                        join task_versions v on v.id = t.current_version_id where t.id = %s""",
                     (task_id,)).fetchone()
    if t is None:
        raise HTTPException(404, f"no published problem {task_id!r}")
    higher = t["spec"]["direction"] == "higher"
    split = "test" if test_shown(conn, task_id, t["spec"], None) else "validation"
    rows = conn.execute(f"""
        with s as (select user_id, received_at, (splits->'{split}'->>'raw')::float8 as raw from submissions
                   where task_version_id = %s and contest_id is null and status = 'done' and counted),
             best as (select distinct on (user_id) user_id, raw, received_at,
                             count(*) over (partition by user_id)::int as tries
                      from s order by user_id, raw {'desc' if higher else 'asc'} nulls last, received_at)
        select b.user_id, u.display_name as name, b.raw, b.tries,
               rank() over (order by b.raw {'desc' if higher else 'asc'})::int as rank
        from best b join users u on u.id = b.user_id where b.raw is not null
        order by rank, b.received_at""", (t["tv"],)).fetchall()
    top = rows[0]["raw"] if rows else None
    mn, sc = t["min_by_split"][split], t["sc_by_split"][split]
    return {"split": split, "rows": [{**r, "me": r["user_id"] == user["id"],
                      "points": scoring.points(r["raw"], mn, sc, top, t["spec"]["direction"])} for r in rows]}


@router.post("/admin/tasks/{task_id}/open")
def open_for_practice(task_id: str, user=Depends(require_role("coach", "admin")), conn=Depends(get_conn)):
    current_version(conn, task_id)
    ensure_kit_public(conn, task_id)  # locks the row: a contest being saved right now is seen below
    if conn.execute(f"select {IN_OPEN_CONTEST} as busy from tasks t where id = %s", (task_id,)).fetchone()["busy"]:
        raise HTTPException(409, "this problem is in a contest that has not ended; it opens by itself when that is over")
    conn.execute("update tasks set open_at = coalesce(open_at, now()) where id = %s", (task_id,))
    return {"id": task_id, "open": True}
