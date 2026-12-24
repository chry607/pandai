"""Coach publishing: upload a task package zip to private R2, then publish it on Modal. The zip holds
the hidden labels, so R2 has it only until Modal is done; the lasting copy is on the labels Volume.

    POST /admin/tasks/uploads          {size_bytes} → {job_id, upload_url, headers}
    (the CLI PUTs the zip to upload_url)
    POST /admin/tasks/publish/{job}    → spawns publish_task on Modal. 428 if it would replace a problem or
                                         looks like another one: again with ?confirm=true goes ahead
    GET  /admin/tasks/publish/{job}    → status; records the result in Neon once Modal is done
    GET  /admin/tasks/{task}/package   → a published version's package zip
    DELETE /admin/tasks/{task}         → nobody can use the problem any more; its results stay
    POST /admin/tasks/{task}/restore   → a deleted problem is back, hidden from students
"""
import logging
import uuid
import zipfile
import zlib

import yaml  # comes with uvicorn[standard]
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

import dispatch
import storage
from auth import require_role
from db import get_conn

log = logging.getLogger(__name__)
router = APIRouter(prefix="/admin/tasks")
coach = require_role("coach", "admin")

MAX_ZIP = 5 * 2**30  # R2's limit for one PUT
ZIP_TYPE = "application/zip"


class UploadRequest(BaseModel):
    size_bytes: int = Field(gt=0, le=MAX_ZIP)


@router.post("/uploads")
def create_upload(req: UploadRequest, user=Depends(coach), conn=Depends(get_conn)):
    job = uuid.uuid4()
    key = f"task-packages/{job}.zip"
    conn.execute("insert into publish_jobs (id, user_id, r2_key, size_bytes, status) values (%s, %s, %s, %s, 'uploading')",
                 (job, user["id"], key, req.size_bytes))
    return {"job_id": str(job), "upload_url": storage.presign_put(key, req.size_bytes, ZIP_TYPE),
            "headers": {"Content-Type": ZIP_TYPE}}


def _job(conn, job_id: uuid.UUID, user: dict, lock=False) -> dict:
    row = conn.execute("select * from publish_jobs where id = %s" + (" for update" if lock else ""),
                       (job_id,)).fetchone()
    if row is None or (row["user_id"] != user["id"] and user["role"] != "admin"):
        raise HTTPException(404, "no such publish job")
    return row


def _missing(names: set[str], entry) -> list[str]:
    """What a package can't do without (grader/taskpkg.py check_package): told at once, not after some minutes on the judge."""
    entry = str(entry)
    ext = entry.rpartition(".")[2]
    files = ["statement.md", "grader.py", f"starter/{entry}", f"baseline.{ext}", f"reference.{ext}"]
    folders = ["data/public/dev/"] + [f"data/private/{s}/" for s in ("prevalidation", "validation", "test")]
    folders = [f + k for f in folders for k in ("inputs/", "labels/")]
    return [f for f in files if f not in names] + [f for f in folders if not any(n.startswith(f) and n != f for n in names)]


def _look_inside(key: str, size: int) -> tuple[str, str, str | None]:
    """(id, title, statement) of an uploaded package. The judge checks everything else."""
    def text(z, name):
        if z.getinfo(name).file_size > 2**20:
            raise ValueError(f"{name} is larger than 1 MB")
        return z.read(name).decode()

    try:
        with zipfile.ZipFile(storage.open_file(key, size)) as z:
            names = set(z.namelist())
            tops = {n.split("/")[0] for n in names} - {"__MACOSX"}
            folder = "" if "task.yaml" in names else f"{tops.pop()}/" if len(tops) == 1 else ""
            if f"{folder}task.yaml" not in names:
                raise ValueError("no task.yaml at the top of the zip (or inside its one folder): zip the problem's folder itself")
            spec = yaml.safe_load(text(z, f"{folder}task.yaml"))
            if not (isinstance(spec, dict) and isinstance(spec.get("id"), str) and isinstance(spec.get("title"), str)):
                raise ValueError("task.yaml needs an id and a title")
            if missing := _missing({n.removeprefix(folder) for n in names if n.startswith(folder)}, spec.get("entry", "solution.py")):
                raise ValueError(f"the folder is not complete, missing: {', '.join(missing)}. `pandai task test` checks all of it")
            statement = text(z, f"{folder}statement.md") if f"{folder}statement.md" in names else None
    except (ValueError, zipfile.BadZipFile, zlib.error, yaml.YAMLError, NotImplementedError, RuntimeError, EOFError) as exc:
        raise HTTPException(422, f"could not read the package: {exc}") from None
    return spec["id"], spec["title"], statement


def _conflicts(conn, task_id: str, title: str, statement: str | None, updating: bool) -> list[str]:
    """What the setter should know before this package is published, a sentence each."""
    found = []
    old = conn.execute("""select t.title, t.current_version_id is null as deleted, v.published_at, u.name from tasks t
                          left join task_versions v on v.id = t.current_version_id left join users u on u.id = v.published_by
                          where t.id = %s""", (task_id,)).fetchone()
    if old and old["deleted"]:
        found.append(f"A deleted problem had the id {task_id} (“{old['title']}”). Publishing brings that one back, with its old results.")
    elif old and not updating:
        found.append(f"The id {task_id} is already published (“{old['title']}”, {old['published_at']:%b %-d, %Y}"
                     + (f", by {old['name']}" if old["name"] else "") + "). This replaces its current version.")
    if old and not old["deleted"]:
        waiting = conn.execute("""select distinct c.id, c.title from contests c join contest_tasks ct on ct.contest_id = c.id
                                  join task_versions v on v.id = ct.task_version_id
                                  where v.task_id = %s and c.start_at > now() order by c.id""", (task_id,)).fetchall()
        found += [f"“{c['title']}” keeps the version it has now until you save that contest again." for c in waiting]
    for t in conn.execute("""select t.id, t.title, lower(btrim(t.title)) = lower(btrim(%s)) as same_title,
                                    exists (select 1 from task_versions p where p.task_id = t.id
                                            and p.practice_opened_at is not null) as practised
                             from tasks t join task_versions v on v.id = t.current_version_id
                             where t.id <> %s and (lower(btrim(t.title)) = lower(btrim(%s)) or btrim(v.statement, E' \\n\\r\\t') = %s)
                             order by t.id""", (title, task_id, title, (statement or "").strip() or None)):
        found.append(f"It has the same {'title' if t['same_title'] else 'statement'} as {t['id']} (“{t['title']}”)"
                     + (", which students have already practised." if t["practised"] else "."))
    return found


@router.post("/publish/{job_id}")
def start_publish(job_id: uuid.UUID, update: str | None = None, confirm: bool = False,
                  user=Depends(coach), conn=Depends(get_conn)):
    """update: the problem this is meant to be a new version of; any other package is refused."""
    job = _job(conn, job_id, user, lock=True)
    if job["status"] != "uploading":
        raise HTTPException(409, f"this job is already {job['status']}")
    if storage.size_of(job["r2_key"]) != job["size_bytes"]:
        raise HTTPException(409, "the upload is missing or incomplete; upload again")
    task_id, title, statement = _look_inside(job["r2_key"], job["size_bytes"])
    if update and task_id != update:
        raise HTTPException(409, f"this package is {task_id} (“{title}”), not {update}; nothing was changed")
    if not confirm and (found := _conflicts(conn, task_id, title, statement, updating=bool(update))):
        raise HTTPException(428, " ".join(found))
    try:
        call_id = dispatch.spawn("publish_task", storage.presign_get(job["r2_key"]))
    except dispatch.JudgeDown:
        raise HTTPException(503, "the judge is not reachable right now; publish again in a minute") from None
    conn.execute("update publish_jobs set status = 'running', modal_call_id = %s where id = %s", (call_id, job_id))
    dispatch.wake.set()
    return {"job_id": str(job_id), "status": "running"}


@router.get("/publish/{job_id}")
def publish_status(job_id: uuid.UUID, user=Depends(coach), conn=Depends(get_conn)):
    job = _job(conn, job_id, user, lock=True)
    if job["status"] == "running":
        job = finish_if_done(conn, job)
    return {k: job[k] for k in ("status", "result", "error")} | {"job_id": str(job_id)}


def finish_if_done(conn, job: dict) -> dict:
    """Records a running job's result once Modal is done. The caller has locked its row."""
    try:
        result = dispatch.result(job["modal_call_id"])
    except dispatch.JudgeFailed as exc:  # the publisher itself crashed
        status, result, error = "failed", None, str(exc)
    else:
        if result is dispatch.RUNNING:
            return job
        status, error = ("published" if result.get("ok") else "rejected"), None
        if result.get("ok"):
            _record_version(conn, result, job["user_id"])
    try:
        storage.delete(job["r2_key"])
    except Exception:  # noqa: BLE001 - the result matters more; the object is private anyway
        log.exception("could not delete %s", job["r2_key"])
    return conn.execute(
        """update publish_jobs set status = %s, result = %s, error = %s, finished_at = now()
           where id = %s returning *""", (status, Jsonb(result), error, job["id"])).fetchone()


def _record_version(conn, r: dict, user_id: int):
    statement = r.pop("statement", None)  # kept once, on the version, not in the job's result too
    conn.execute("""insert into tasks (id, title) values (%s, %s)
                    on conflict (id) do update set title = excluded.title, updated_at = now()""",
                 (r["task"], r["spec"]["title"]))
    version_id = conn.execute(
        """insert into task_versions (task_id, version, hf_repo, hf_revision, kit_zip, statement, spec, min_by_split,
                                      sc_by_split, reference_wall_s, published_by)
           values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           on conflict (task_id, version) do update set hf_revision = excluded.hf_revision, kit_zip = excluded.kit_zip,
               statement = excluded.statement,
               min_by_split = excluded.min_by_split, sc_by_split = excluded.sc_by_split,
               reference_wall_s = excluded.reference_wall_s, published_at = now()
           returning id""",
        (r["task"], r["version"], r["hf_repo"], r["hf_revision"], r.get("kit_zip", False), statement, Jsonb(r["spec"]),
         Jsonb(r["min_by_split"]), Jsonb(r["sc_by_split"]), r["reference_wall_s"], user_id)).fetchone()["id"]
    conn.execute("update tasks set current_version_id = %s where id = %s", (version_id, r["task"]))


@router.delete("/{task_id}")
def delete_task(task_id: str, user=Depends(coach), conn=Depends(get_conn)):
    """Takes a problem away from everybody. Without a current version it counts as not published, for
    practice and for contests. Its versions stay: past contests and results need them, and so does the
    rule that a problem students have practised on can't be in a contest."""
    row = conn.execute("select current_version_id as v from tasks where id = %s for update", (task_id,)).fetchone()
    if row is None or row["v"] is None:
        raise HTTPException(404, f"no published problem {task_id!r}")
    busy = conn.execute("""select c.title from contests c join contest_tasks ct on ct.contest_id = c.id
                           join task_versions v on v.id = ct.task_version_id
                           where v.task_id = %s and c.finalized_at is null order by c.start_at limit 1""", (task_id,)).fetchone()
    if busy:
        raise HTTPException(409, f"it is in “{busy['title']}”, which isn't over; take it out of that contest first")
    conn.execute("update tasks set current_version_id = null, open_at = null, updated_at = now() where id = %s", (task_id,))
    log.info("%s deleted by user %s", task_id, user["id"])
    return {"id": task_id, "deleted": True}


# How long a deleted problem can be restored; the website's list of them says so too (web/app/(app)/setter/data.ts).
# While a problem has no current version, updated_at is when it was deleted.
EXPIRED = "current_version_id is null and updated_at <= now() - interval '30 days'"


def purge_deleted(conn) -> list[str]:
    """Removes problems deleted 30 days ago. One that was used keeps its rows, which nobody can restore
    or see in the bank: contest results and submissions need them, and so does the rule that a practised
    problem can't be in a contest. Files on Modal and Hugging Face stay: the dev and the production
    site share them, and this database can't tell whether the other one still has the problem."""
    ids = [r["id"] for r in conn.execute(f"""
        select id from tasks t where {EXPIRED} and kit_public_at is null
            and not exists (select 1 from submissions s where s.task_id = t.id)
            and not exists (select 1 from clarifications q where q.task_id = t.id)
            and not exists (select 1 from task_versions v where v.task_id = t.id and (
                v.practice_opened_at is not null
                or exists (select 1 from contest_tasks c where c.task_version_id = v.id)
                or exists (select 1 from input_downloads d where d.task_version_id = v.id)))
        for update skip locked""")]
    if ids:
        conn.execute("update posts set task_id = null where task_id = any(%s)", (ids,))
        conn.execute("delete from problem_notes where task_id = any(%s)", (ids,))
        conn.execute("delete from plan_tasks where task_id = any(%s)", (ids,))
        conn.execute("delete from task_versions where task_id = any(%s)", (ids,))
        conn.execute("delete from tasks where id = any(%s)", (ids,))
        log.info("removed for good, 30 days after they were deleted: %s", ", ".join(ids))
    return ids


@router.post("/{task_id}/restore")
def restore_task(task_id: str, user=Depends(coach), conn=Depends(get_conn)):
    row = conn.execute(f"""update tasks set updated_at = now(), current_version_id = (
                              select id from task_versions where task_id = tasks.id order by published_at desc, id desc limit 1)
                          where id = %s and current_version_id is null and not ({EXPIRED})
                          returning current_version_id as v""", (task_id,)).fetchone()
    if row is None or row["v"] is None:
        raise HTTPException(404, f"no deleted problem {task_id!r}; 30 days after it was deleted a problem is gone for good")
    return {"id": task_id, "deleted": False}


@router.get("/{task_id}/package")
def package(task_id: str, version: str | None = Query(default=None, pattern="^[0-9a-f]{16}$"),
            user=Depends(coach), conn=Depends(get_conn)):
    """The zip that published this version (the current one by default), for editing and
    publishing again. It holds the hidden data, so only problem setters and admins get it."""
    if version is None:
        row = conn.execute("""select v.version from tasks t join task_versions v on v.id = t.current_version_id
                              where t.id = %s""", (task_id,)).fetchone()
        if row is None:
            raise HTTPException(404, f"no published problem {task_id!r}")
        version = row["version"]
    elif not conn.execute("select 1 from task_versions where task_id = %s and version = %s",
                          (task_id, version)).fetchone():
        raise HTTPException(404, f"{task_id} has no version {version}")
    body = _package(conn, task_id, version)
    if body is None:
        raise HTTPException(404, f"the package of {task_id} version {version} is not stored")
    return StreamingResponse(body, media_type=ZIP_TYPE, headers={
        "Content-Disposition": f'attachment; filename="{task_id}-{version}.zip"'})


def _package(conn, task_id: str, version: str):
    """The zip's bytes, or None. The first piece is read here, so a missing file is a clean 404."""
    def started(pieces):
        pieces = iter(pieces)
        first = next(pieces, b"")

        def body():
            yield first
            yield from pieces
        return body()

    try:
        return started(dispatch.package(task_id, version))
    except FileNotFoundError:
        pass
    # Versions published before the Volume kept packages: the upload is still in R2.
    job = conn.execute("""select r2_key from publish_jobs where status = 'published'
                          and result->>'task' = %s and result->>'version' = %s
                          order by finished_at desc limit 1""", (task_id, version)).fetchone()
    try:
        return job and started(storage.chunks(job["r2_key"]))
    except FileNotFoundError:
        return None
