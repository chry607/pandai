"""Coach publishing: upload a task package zip to private R2, then publish it on Modal. The zip holds
the hidden labels, so R2 has it only until Modal is done; the lasting copy is on the labels Volume.

    POST /admin/tasks/uploads          {size_bytes} → {job_id, upload_url, headers}
    (the CLI PUTs the zip to upload_url)
    POST /admin/tasks/publish/{job}    → spawns publish_task on Modal
    GET  /admin/tasks/publish/{job}    → status; records the result in Neon once Modal is done
    GET  /admin/tasks/{task}/package   → a published version's package zip
"""
import logging
import uuid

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


@router.post("/publish/{job_id}")
def start_publish(job_id: uuid.UUID, user=Depends(coach), conn=Depends(get_conn)):
    job = _job(conn, job_id, user, lock=True)
    if job["status"] != "uploading":
        raise HTTPException(409, f"this job is already {job['status']}")
    if storage.size_of(job["r2_key"]) != job["size_bytes"]:
        raise HTTPException(409, "the upload is missing or incomplete; upload again")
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
