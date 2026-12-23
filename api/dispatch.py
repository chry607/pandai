"""The one place that talks to the judge on Modal: start work, read results, watch the budget.

The API pulls results (result()); Modal never calls back and holds no database secret.
"""
import logging
import threading
from collections.abc import Iterator

import modal
from fastapi import HTTPException

import quotas

log = logging.getLogger(__name__)
APP = "icaic-grader"                   # grader/runner.py
LABELS_VOLUME = "icaic-task-labels"
RUNNING = object()                     # result() of a call that has not finished
wake = threading.Event()               # set when there is something new for ticker.py to follow


class JudgeDown(Exception):
    """Modal did not take the call: retry later."""


class JudgeFailed(Exception):
    """The call was taken and failed: the platform's fault, not the submission's."""


def spawn(function: str, *args) -> str:
    """Start a call; its id goes to result()."""
    try:
        return modal.Function.from_name(APP, function).spawn(*args).object_id
    except modal.exception.Error as exc:
        log.exception("could not start %s", function)
        raise JudgeDown(f"{type(exc).__name__}: {exc}") from exc


def result(call_id: str, wait_s: float = 0):
    """What a finished call returned, or RUNNING."""
    try:
        return modal.FunctionCall.from_id(call_id).get(timeout=wait_s)
    except (modal.exception.FunctionTimeoutError, modal.exception.OutputExpiredError) as exc:
        # Subclasses of modal's TimeoutError, but these calls will never finish.
        raise JudgeFailed(type(exc).__name__) from exc
    except (TimeoutError, modal.exception.TimeoutError):  # get() raises the built-in one
        return RUNNING
    except Exception as exc:  # noqa: BLE001 - whatever the remote function raised
        log.exception("Modal call %s failed", call_id)
        raise JudgeFailed(f"{type(exc).__name__}: {exc}") from exc


def call(function: str, *args, wait_s: float = 100):
    """Run a short function now, for a request that needs its effect. 503 when that can't be done."""
    try:
        value = result(spawn(function, *args), wait_s)
    except (JudgeDown, JudgeFailed) as exc:
        raise HTTPException(503, "the judge is not reachable right now; try again in a minute") from exc
    if value is RUNNING:
        raise HTTPException(503, "this is still being prepared; try again in a minute")
    return value


def package(task_id: str, version: str) -> Iterator[bytes]:
    """A published package zip, from the Volume that holds the labels. FileNotFoundError if none."""
    return modal.Volume.from_name(LABELS_VOLUME).read_file(f"{task_id}/{version}.zip")


def month_spend(conn) -> float:
    """This month's Modal cost: Modal's own total, copied hourly by usage.py, plus an upper
    estimate of what was graded since."""
    return conn.execute("""
        with month as (select date_trunc('month', now() at time zone 'UTC') as utc),
             bill as (select b.metered_cost, b.synced_at from modal_billing b, month where b.cycle = month.utc::date)
        select coalesce((select metered_cost from bill), 0)::float8 + coalesce((
            select sum(est_cost_usd) from submissions, month
            where kind = 'run' and status in ('running', 'done')
              and received_at >= greatest(month.utc at time zone 'UTC',
                                          (select synced_at - interval '1 hour' from bill))), 0) as usd
        """).fetchone()["usd"]


def paused(conn) -> bool:
    """Whether mock grading waits because the month's Modal budget is nearly used up."""
    return month_spend(conn) >= quotas.BUDGET_GUARD_USD
