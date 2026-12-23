"""Problems as students use them: the kit, practice, the practice leaderboard.

    GET  /tasks                            published problems the caller can practise
    GET  /tasks/{id}[?contest=n]           the version to work on (during a contest: the one it
                                           pinned) and where its kit is
    POST /tasks/{id}/hidden-inputs-link    practice, step 1: a 15-minute link to the hidden inputs
    POST /tasks/{id}/predictions           practice, step 2: an upload slot for the outputs
                                           (then POST /submissions/{sid}/submit scores them)
    GET  /tasks/{id}/leaderboard           best validation score per person
    POST /admin/tasks/{id}/open            show a problem to students and make its kit public

Practice never runs student code here or on Modal. `icaic evaluate` downloads the hidden inputs,
runs the solution on the student's machine, deletes the inputs and uploads the outputs. Labels never
leave Modal, and the test inputs do not either while test scores are hidden (submissions.test_shown).
"""
import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

import dispatch
import quotas
import scoring
import storage
from auth import current_user, require_role
from db import get_conn
from submissions import check_limits, check_rate, current_version, is_setter, practice_splits, running_contest

router = APIRouter()
ZIP_TYPE = "application/zip"

# A contest pins its problems until it ends, whatever was opened before.
IN_OPEN_CONTEST = """exists (select 1 from contest_tasks ct join task_versions v on v.id = ct.task_version_id
                             join contests c on c.id = ct.contest_id where v.task_id = t.id and c.end_at > now())"""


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
                                 "make one from the task folder with `icaic task kit <folder>`")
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
    if tv["spec"].get("interactive"):
        raise HTTPException(409, "in this problem the hidden data is the answer, so it is scored only on your own "
                                 "machine: use `icaic test`")
    return tv


@router.post("/tasks/{task_id}/hidden-inputs-link")
def hidden_inputs_link(task_id: str, user=Depends(current_user), conn=Depends(get_conn)):
    tv = _practice_version(conn, user, task_id)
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
    if not is_setter(user):  # setters have the hidden data already; their tests don't use a problem up
        conn.execute("""update task_versions set practice_opened_at = now()
                        where id = %s and practice_opened_at is null""", (tv["id"],))
    conn.execute("insert into input_downloads (user_id, task_version_id) values (%s, %s)", (user["id"], tv["id"]))
    return {"version": tv["version"], "splits": splits, "url": storage.presign_get(key, expires=900)}


class Predictions(BaseModel):
    version: str = Field(pattern="^[0-9a-f]{16}$")
    size_bytes: int = Field(gt=0, le=quotas.MAX_PREDICTIONS_BYTES)
    sha256: str = Field(pattern="^[0-9a-f]{64}$")
    wall_s: float | None = Field(default=None, ge=0, lt=1e7)    # what the student's machine measured,
    peak_mb: float | None = Field(default=None, ge=0, lt=1e7)   # for information only


@router.post("/tasks/{task_id}/predictions")
def predictions(task_id: str, req: Predictions, user=Depends(current_user), conn=Depends(get_conn)):
    _practice_version(conn, user, task_id)
    # Scored against the version whose inputs this person downloaded, even if a newer one came out since.
    tv = conn.execute("""select v.id, v.spec from task_versions v where v.task_id = %s and v.version = %s
                         and exists (select 1 from input_downloads d where d.task_version_id = v.id and d.user_id = %s)""",
                      (task_id, req.version, user["id"])).fetchone()
    if tv is None:
        raise HTTPException(409, "these outputs were not made with this problem's hidden inputs; run `icaic evaluate`")
    check_rate(conn, user)
    left = check_limits(conn, user, tv, None, None, req.sha256, practice=True)
    sid = uuid.uuid4()
    key = f"predictions/{sid}.zip"
    conn.execute("""insert into submissions (id, user_id, task_id, task_version_id, kind, filename, size_bytes,
                        sha256, r2_key, status, wall_s, peak_mb)
                    values (%s, %s, %s, %s, 'predictions', 'predictions.zip', %s, %s, %s, 'uploading', %s, %s)""",
                 (sid, user["id"], task_id, tv["id"], req.size_bytes, req.sha256, key, req.wall_s, req.peak_mb))
    return {"id": str(sid), "upload_url": storage.presign_put(key, req.size_bytes, ZIP_TYPE, expires=900),
            "headers": {"Content-Type": ZIP_TYPE}, "left": left}


@router.get("/tasks/{task_id}/leaderboard")
def leaderboard(task_id: str, user=Depends(current_user), conn=Depends(get_conn)):
    t = conn.execute("""select v.id as tv, v.spec, v.min_by_split, v.sc_by_split from tasks t
                        join task_versions v on v.id = t.current_version_id where t.id = %s""",
                     (task_id,)).fetchone()
    if t is None:
        raise HTTPException(404, f"no published problem {task_id!r}")
    higher = t["spec"]["direction"] == "higher"
    rows = conn.execute(f"""
        with s as (select user_id, received_at, (splits->'validation'->>'raw')::float8 as raw from submissions
                   where task_version_id = %s and contest_id is null and status = 'done' and counted),
             best as (select distinct on (user_id) user_id, raw, received_at,
                             count(*) over (partition by user_id)::int as tries
                      from s order by user_id, raw {'desc' if higher else 'asc'} nulls last, received_at)
        select b.user_id, coalesce(u.name, u.student_number) as name, b.raw, b.tries,
               rank() over (order by b.raw {'desc' if higher else 'asc'})::int as rank
        from best b join users u on u.id = b.user_id where b.raw is not null
        order by rank, b.received_at""", (t["tv"],)).fetchall()
    top = rows[0]["raw"] if rows else None
    mn, sc = t["min_by_split"]["validation"], t["sc_by_split"]["validation"]
    return {"rows": [{**r, "me": r["user_id"] == user["id"],
                      "points": scoring.points(r["raw"], mn, sc, top, t["spec"]["direction"])} for r in rows]}


@router.post("/admin/tasks/{task_id}/open")
def open_for_practice(task_id: str, user=Depends(require_role("coach", "admin")), conn=Depends(get_conn)):
    current_version(conn, task_id)
    ensure_kit_public(conn, task_id)  # locks the row: a contest being saved right now is seen below
    if conn.execute(f"select {IN_OPEN_CONTEST} as busy from tasks t where id = %s", (task_id,)).fetchone()["busy"]:
        raise HTTPException(409, "this problem is in a contest that has not ended; it opens by itself when that is over")
    conn.execute("update tasks set open_at = coalesce(open_at, now()) where id = %s", (task_id,))
    return {"id": task_id, "open": True}
