"""Background upkeep while the API is up: records finished gradings and publishings, starts the
gradings that waited, makes a contest's kits public when it starts, finalizes ended contests and removes problems deleted 30 days ago.

Pages do most of this on demand too, so nothing breaks while Render's free plan has the API asleep.
Between jobs the thread leaves the database alone: Neon's free compute hours only count while
something queries it, and a query every minute would use up the month.
"""
import logging
import threading
import time

import contests
import dispatch
import publish
import submissions
import tasks
from db import connect

log = logging.getLogger(__name__)
BUSY_S = 4           # between looks while something is being graded: people watch the page for it
IDLE_S = 3600        # otherwise, unless a contest starts or ends sooner


def tick() -> float:
    """One pass. Returns how many seconds to leave the database alone."""
    with connect() as conn:
        for sub in conn.execute("select * from submissions where status = 'running'").fetchall():
            submissions.finish_if_done(conn, sub)
        for job in conn.execute("select * from publish_jobs where status = 'running' for update skip locked").fetchall():
            publish.finish_if_done(conn, job)
    with connect() as conn:
        for sub in conn.execute("""select * from submissions where status = 'queued'
                                   and (retry_at is null or retry_at <= now())
                                   order by received_at for update skip locked""").fetchall():
            if sub["kind"] == "predictions" or not dispatch.paused(conn):
                submissions.start(conn, sub)
    with connect() as conn:
        for t in conn.execute("""select distinct v.task_id from contests c join contest_tasks ct on ct.contest_id = c.id
                                 join task_versions v on v.id = ct.task_version_id join tasks t on t.id = v.task_id
                                 where c.start_at <= now() and t.kit_public_at is null""").fetchall():
            tasks.ensure_kit_public(conn, t["task_id"])
    with connect() as conn:
        for c in conn.execute("select id from contests where finalized_at is null and end_at <= now()").fetchall():
            contests.finalize_if_due(conn, c["id"])
    with connect() as conn:
        publish.purge_deleted(conn)
    with connect() as conn:
        n = conn.execute("""select
            exists (select 1 from submissions where status = 'running')
                or exists (select 1 from publish_jobs where status = 'running') as running,
            exists (select 1 from contests where finalized_at is null and end_at <= now()) as finalizing,
            (select extract(epoch from min(coalesce(retry_at, now() + interval '10 minutes')) - now())::float8
             from submissions where status = 'queued') as queued_s,   -- no retry_at: waits for the budget
            (select extract(epoch from min(t) - now())::float8 from contests, unnest(array[start_at, end_at]) t
             where t > now()) as contest_s""").fetchone()
    waits = [IDLE_S, n["queued_s"], n["contest_s"]]
    if n["running"]:
        waits.append(BUSY_S)
    elif n["finalizing"] and n["queued_s"] is None:
        waits.append(60)  # only late uploads can hold it up now
    return max(1.0, min(w for w in waits if w is not None))


def start():
    def loop():
        while True:
            try:
                wait = tick()
            except Exception:  # noqa: BLE001 - upkeep must never take the API down
                log.exception("tick failed")
                wait = 60
            if dispatch.wake.wait(wait):
                dispatch.wake.clear()
                time.sleep(BUSY_S)  # the request that woke us commits, the judge gets going
    threading.Thread(target=loop, name="ticker", daemon=True).start()
