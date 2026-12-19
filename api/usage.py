"""Copy usage figures into Neon, where the website's admin dashboard reads them: Modal spend, the
size of the hidden-data Volumes, the R2 bucket's contents and (with a Cloudflare token) R2 requests.

The website never holds a Modal token or R2 keys: the API (and `python admin.py sync-usage`) does this.
"""
import json
import logging
import os
import threading
import urllib.request
from datetime import datetime, timedelta, timezone

import modal
from psycopg.types.json import Jsonb

from db import connect

log = logging.getLogger(__name__)
BACKFILL = timedelta(days=31)  # how far back an empty table is filled
CHUNK = timedelta(days=7)      # hourly reports are fetched a week at a time


def sync_modal(conn) -> int:
    """Upsert hourly cost per app since the last synced hour, and this month's summary.
    Returns the number of hourly rows written."""
    now = datetime.now(timezone.utc)
    last = conn.execute("select max(interval_start) as t from modal_usage").fetchone()["t"]
    # Re-read the last few hours: Modal finalises an hour's cost a little after it ends.
    start = (last.astimezone(timezone.utc) - timedelta(hours=3)) if last else now - BACKFILL
    billing = modal.Workspace.from_context().billing
    written = 0
    while start < now:
        end = min(start + CHUNK, now)
        for r in billing.report(start=start, end=end, resolution="h"):
            conn.execute(
                """insert into modal_usage (interval_start, object_id, app, environment, cost, cost_by_resource)
                   values (%s, %s, %s, %s, %s, %s)
                   on conflict (interval_start, object_id) do update set cost = excluded.cost,
                       cost_by_resource = excluded.cost_by_resource, app = excluded.app""",
                (r.interval_start, r.object_id, r.description, r.environment_name, r.cost,
                 Jsonb({k: str(v) for k, v in r.cost_by_resource.items()})))
            written += 1
        start = end
    summary = billing.summary(cycle="this month")
    conn.execute(
        """insert into modal_billing (cycle, metered_cost, billed_cost, breakdown) values (%s, %s, %s, %s)
           on conflict (cycle) do update set metered_cost = excluded.metered_cost,
               billed_cost = excluded.billed_cost, breakdown = excluded.breakdown, synced_at = now()""",
        (now.date().replace(day=1), summary.metered_cost, summary.billed_cost,
         Jsonb({k: str(v) for k, v in summary.metered_cost_breakdown.items()})))
    return written


VOLUMES = ("icaic-task-inputs", "icaic-task-labels")  # grader/runner.py
# Hidden-data backup prefixes in R2 (PLAN.md): kept per task and version, everything else per prefix.
R2_PER_VERSION = ("inputs", "labels")
# Cloudflare's R2 operation classes. Deletes and aborted uploads are free; everything else is class B.
CLASS_A = {"ListBuckets", "PutBucket", "ListObjects", "PutObject", "CopyObject", "CompleteMultipartUpload",
           "CreateMultipartUpload", "ListMultipartUploads", "UploadPart", "UploadPartCopy", "ListParts",
           "PutBucketEncryption", "PutBucketCors", "PutBucketLifecycleConfiguration",
           "LifecycleStorageTierTransition"}
FREE = {"DeleteObject", "DeleteObjects", "DeleteBucket", "AbortMultipartUpload"}


def _replace_areas(conn, source: str, areas: dict[str, list[int]]):
    """Swap one source's rows for a fresh listing, in one transaction, so the page never sees half."""
    with conn.transaction():
        conn.execute("delete from storage_areas where source = %s", (source,))
        for area, (size, count) in areas.items():
            conn.execute("insert into storage_areas (source, area, bytes, objects) values (%s, %s, %s, %s)",
                         (source, area, size, count))


def sync_r2(conn) -> int:
    """List the whole bucket and record size and object count per area. Returns objects seen."""
    import storage  # needs the R2_* variables, which only the API has
    areas: dict[str, list[int]] = {}
    seen = 0
    for page in storage.client().get_paginator("list_objects_v2").paginate(Bucket=storage.bucket()):
        for o in page.get("Contents", []):
            parts = o["Key"].split("/")
            key = "/".join(parts[:3]) if parts[0] in R2_PER_VERSION and len(parts) > 3 else (
                parts[0] if len(parts) > 1 else "(top level)")
            a = areas.setdefault(key, [0, 0])
            a[0] += o["Size"]
            a[1] += 1
            seen += 1
    _replace_areas(conn, "r2", areas)
    return seen


def sync_volumes(conn) -> int:
    """Record the size of every task version on the hidden-data Volumes. Returns files seen."""
    areas: dict[str, list[int]] = {}
    seen = 0
    for name in VOLUMES:
        for e in modal.Volume.from_name(name).listdir("/", recursive=True):
            if e.type != modal.volume.FileEntryType.FILE:
                continue
            parts = e.path.strip("/").split("/")
            # <task>/<version>/... per version; a file beside the versions (current.json) is per task.
            a = areas.setdefault("/".join([name, *parts[:2 if len(parts) > 2 else 1]]), [0, 0])
            a[0] += e.size
            a[1] += 1
            seen += 1
    _replace_areas(conn, "volume", areas)
    return seen


def sync_r2_operations(conn, days: int = 35) -> int:
    """Daily class A / class B request counts from Cloudflare's GraphQL analytics. Returns days written."""
    today = datetime.now(timezone.utc).date()
    query = """query($account: String!, $start: Date!, $end: Date!) { viewer { accounts(filter: {accountTag: $account}) {
        r2OperationsAdaptiveGroups(limit: 10000, filter: {date_geq: $start, date_leq: $end}) {
          sum { requests } dimensions { date actionType } } } } }"""
    body = json.dumps({"query": query, "variables": {
        "account": os.environ["R2_ACCOUNT_ID"], "start": str(today - timedelta(days=days)), "end": str(today)}})
    req = urllib.request.Request("https://api.cloudflare.com/client/v4/graphql", data=body.encode(), headers={
        "Authorization": f"Bearer {os.environ['CLOUDFLARE_API_TOKEN']}", "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.load(r)
    if data.get("errors"):
        raise RuntimeError(f"Cloudflare analytics: {data['errors'][0].get('message')}")
    per_day: dict[str, list[int]] = {}
    for account in data["data"]["viewer"]["accounts"]:
        for g in account["r2OperationsAdaptiveGroups"]:
            action, n = g["dimensions"]["actionType"], g["sum"]["requests"]
            if action in FREE:
                continue
            per_day.setdefault(g["dimensions"]["date"], [0, 0])[0 if action in CLASS_A else 1] += n
    for day, (a, b) in per_day.items():
        conn.execute("""insert into r2_operations (day, class_a, class_b) values (%s, %s, %s)
                        on conflict (day) do update set class_a = excluded.class_a, class_b = excluded.class_b,
                            synced_at = now()""", (day, a, b))
    return len(per_day)


def sync_all(conn):
    """Each part runs only where its credentials are set, and one failing does not stop the others."""
    r2 = ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET")
    parts = [("modal spend", ("MODAL_TOKEN_ID",), sync_modal),
             ("modal volumes", ("MODAL_TOKEN_ID",), sync_volumes),
             ("r2 bucket", r2, sync_r2),
             ("r2 requests", ("R2_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"), sync_r2_operations)]
    for label, needs, fn in parts:
        if not all(os.environ.get(n) for n in needs):
            log.info("%s sync skipped: %s not set", label, " / ".join(needs))
            continue
        try:
            with conn.transaction():  # a savepoint: one failure rolls back only its own part
                log.info("%s sync: %s", label, fn(conn))
        except Exception:  # noqa: BLE001 - a failed sync must never take the API down
            log.exception("%s sync failed", label)


def start_hourly_sync():
    """Run sync_all in the background every hour for as long as the API is up."""
    def loop():
        while True:
            try:
                with connect() as conn:
                    sync_all(conn)
            except Exception:  # noqa: BLE001
                log.exception("usage sync failed")
            stop.wait(3600)
    stop = threading.Event()
    threading.Thread(target=loop, name="usage-sync", daemon=True).start()
