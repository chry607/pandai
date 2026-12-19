"""Coach publishing: upload a task package zip to private R2, then publish it on Modal.

    POST /admin/tasks/uploads          {size_bytes} → {job_id, upload_url, headers}
    (the CLI PUTs the zip to upload_url)
    POST /admin/tasks/publish/{job}    → spawns publish_task on Modal
    GET  /admin/tasks/publish/{job}    → status; records the result in Neon once Modal is done
"""
import uuid

import modal
from fastapi import APIRouter, Depends, HTTPException
from psycopg.types.json import Jsonb
from pydantic import BaseModel, Field

import storage
from auth import require_role
from db import get_conn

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
    fn = modal.Function.from_name("icaic-grader", "publish_task")
    call = fn.spawn(storage.presign_get(job["r2_key"]))
    conn.execute("update publish_jobs set status = 'running', modal_call_id = %s where id = %s",
                 (call.object_id, job_id))
    return {"job_id": str(job_id), "status": "running"}


@router.get("/publish/{job_id}")
def publish_status(job_id: uuid.UUID, user=Depends(coach), conn=Depends(get_conn)):
    job = _job(conn, job_id, user, lock=True)
    if job["status"] == "running":
        job = _finish_if_done(conn, job)
    return {k: job[k] for k in ("status", "result", "error")} | {"job_id": str(job_id)}


def _finish_if_done(conn, job: dict) -> dict:
    try:
        result = modal.FunctionCall.from_id(job["modal_call_id"]).get(timeout=0)
    except (TimeoutError, modal.exception.TimeoutError):  # get(timeout=0) raises the built-in one
        return job  # still running
    except Exception as exc:  # noqa: BLE001 - the publisher itself crashed
        status, result, error = "failed", None, f"{type(exc).__name__}: {exc}"
    else:
        status, error = ("published" if result.get("ok") else "rejected"), None
        if result.get("ok"):
            _record_version(conn, result, job["user_id"])
    return conn.execute(
        """update publish_jobs set status = %s, result = %s, error = %s, finished_at = now()
           where id = %s returning *""", (status, Jsonb(result), error, job["id"])).fetchone()


def _record_version(conn, r: dict, user_id: int):
    conn.execute("""insert into tasks (id, title) values (%s, %s)
                    on conflict (id) do update set title = excluded.title, updated_at = now()""",
                 (r["task"], r["spec"]["title"]))
    version_id = conn.execute(
        """insert into task_versions (task_id, version, hf_repo, hf_revision, spec, min_by_split,
                                      sc_by_split, reference_wall_s, published_by)
           values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
           on conflict (task_id, version) do update set hf_revision = excluded.hf_revision,
               min_by_split = excluded.min_by_split, sc_by_split = excluded.sc_by_split,
               reference_wall_s = excluded.reference_wall_s, published_at = now()
           returning id""",
        (r["task"], r["version"], r["hf_repo"], r["hf_revision"], Jsonb(r["spec"]),
         Jsonb(r["min_by_split"]), Jsonb(r["sc_by_split"]), r["reference_wall_s"], user_id)).fetchone()["id"]
    conn.execute("update tasks set current_version_id = %s where id = %s", (version_id, r["task"]))
