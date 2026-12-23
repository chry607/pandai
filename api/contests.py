"""Mock contests: final picks, leaderboards, disqualification and finalization (scoring in scoring.py).

    PUT    /contests/{id}/selections              {task_id, submission_ids: [≤2]}   until the end
    GET    /contests/{id}/leaderboard             live (validation, frozen for students after freeze_at)
                                                  or final (test scores of the picked submissions)
    PUT    /admin/contests/{id}/disqualified/{participant}    {reason}
    DELETE /admin/contests/{id}/disqualified/{participant}

The participant is a person, or in a team contest the team. Contests are created and edited by
problem setters on the website, straight in the database. A contest is finalized after its end, once
nothing of it is still being graded: missing picks are filled (scoring.auto_select_finals), its
problems open for practice, and the final ranking shows. Every ranking is computed from the stored
results when asked for, so a disqualification or a rejudge needs no recomputation step.

A replay is a finished contest on one person's own clock, started on the website. Its row stands where
the practice runs sent in that time would have ranked; the official rows stay as they are.
"""
import logging
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

import scoring
from auth import current_user, require_role
from db import get_conn
from submissions import finish_if_done, is_setter, team_of

log = logging.getLogger(__name__)
router = APIRouter()
WHO = "coalesce(s.team_id, s.user_id)"  # a contest has only one of the two kinds of participant
REPLAY = 0                                # the replay's participant number: no user or team has it


class Picks(BaseModel):
    task_id: str
    submission_ids: list[uuid.UUID] = Field(max_length=2)


@router.put("/contests/{contest_id}/selections")
def select(contest_id: int, req: Picks, user=Depends(current_user), conn=Depends(get_conn)):
    c = conn.execute("select kind, end_at > now() as open from contests where id = %s", (contest_id,)).fetchone()
    if c is None:
        raise HTTPException(404, "no such contest")
    if not c["open"]:
        raise HTTPException(409, "the contest is over; picks are locked")
    tv = conn.execute("""select ct.task_version_id as id from contest_tasks ct join task_versions v
                         on v.id = ct.task_version_id where ct.contest_id = %s and v.task_id = %s""",
                      (contest_id, req.task_id)).fetchone()
    if tv is None:
        raise HTTPException(404, "not a problem of this contest")
    # Never fall back from team to user: a user's id may equal some team's.
    who = team_of(conn, contest_id, user["id"]) if c["kind"] == "team" else user["id"]
    if who is None:
        raise HTTPException(403, "this is a team contest and you are not on a team in it")
    ids = list(dict.fromkeys(req.submission_ids))
    # Queued and running ones may be picked too; only a platform failure (not counted) may not.
    theirs = f"""select s.id, s.user_id from submissions s where {WHO} = %s and s.contest_id = %s
                 and s.task_version_id = %s and s.status <> 'uploading' and s.counted"""
    mine = {r["id"]: r["user_id"] for r in conn.execute(theirs, (who, contest_id, tv["id"])).fetchall()}
    if not set(ids) <= set(mine):
        raise HTTPException(400, "pick only your own submissions to this problem")
    conn.execute("""delete from selections x using submissions s where s.id = x.submission_id
                    and x.contest_id = %s and x.task_version_id = %s and """ + WHO + " = %s",
                 (contest_id, tv["id"], who))
    for sid in ids:
        conn.execute("""insert into selections (contest_id, user_id, task_version_id, submission_id)
                        values (%s, %s, %s, %s)""", (contest_id, mine[sid], tv["id"], sid))
    return {"task_id": req.task_id, "submission_ids": [str(i) for i in ids]}


def _subs(rows) -> list[scoring.Sub]:
    def raw(r, split):
        return ((r["splits"] or {}).get(split) or {}).get("raw")
    return [scoring.Sub(str(r["id"]), r["who"], r["received_at"], raw(r, "validation"), raw(r, "test")) for r in rows]


def _tasks(conn, contest_id: int) -> list[dict]:
    return conn.execute("""select v.id as tv, v.task_id, t.title, v.version, v.spec, v.min_by_split,
                                  v.sc_by_split, ct.position
                           from contest_tasks ct join task_versions v on v.id = ct.task_version_id
                           join tasks t on t.id = v.task_id
                           where ct.contest_id = %s order by ct.position""", (contest_id,)).fetchall()


def finalize_if_due(conn, contest_id: int) -> bool:
    """Finalizes the contest if it is over and nothing of it is still being graded."""
    c = conn.execute("""select id, finalized_at, end_at <= now() as over from contests
                        where id = %s for update""", (contest_id,)).fetchone()
    if c is None or c["finalized_at"] is not None or not c["over"]:
        return False
    for sub in conn.execute("select * from submissions where contest_id = %s and status = 'running'",
                            (contest_id,)).fetchall():
        finish_if_done(conn, sub)
    # An upload that was started before the end may still be submitted for two minutes after it.
    if conn.execute("""select 1 from submissions s join contests c on c.id = s.contest_id where c.id = %s and (
                           s.status in ('queued', 'running')
                           or (s.status = 'uploading' and c.end_at > now() - interval '2 minutes'))""",
                    (contest_id,)).fetchone():
        return False
    for t in _tasks(conn, contest_id):
        rows = conn.execute(f"""select s.id, {WHO} as who, s.user_id, s.received_at, s.splits,
                                       x.submission_id is not null as picked
                                from submissions s left join selections x
                                     on x.submission_id = s.id and x.contest_id = s.contest_id
                                where s.contest_id = %s and s.task_version_id = %s and s.status = 'done' and s.counted""",
                            (contest_id, t["tv"])).fetchall()
        author = {str(r["id"]): r["user_id"] for r in rows}
        picked = {str(r["id"]) for r in rows if r["picked"]}
        by_participant: dict[int, list] = {}
        for s in _subs(rows):
            by_participant.setdefault(s.who, []).append(s)
        for subs in by_participant.values():
            own = [s.id for s in subs if s.id in picked]
            for sid in scoring.auto_select_finals(subs, own, t["spec"]["direction"]):
                if sid not in picked:
                    conn.execute("""insert into selections (contest_id, user_id, task_version_id, submission_id, auto)
                                    values (%s, %s, %s, %s, true) on conflict do nothing""",
                                 (contest_id, author[sid], t["tv"], sid))
    conn.execute("update contests set finalized_at = now() where id = %s", (contest_id,))
    conn.execute("""update tasks set open_at = now() where open_at is null and id in (
                        select v.task_id from contest_tasks ct join task_versions v on v.id = ct.task_version_id
                        where ct.contest_id = %s)""", (contest_id,))
    log.info("contest %s finalized", contest_id)
    return True


def _names(conn, contest_id: int, kind: str, ids) -> dict[int, dict]:
    if kind == "team":
        rows = conn.execute("""select t.id, t.name, array_agg(coalesce(u.name, u.student_number) order by u.name) as members
                               from contest_teams t join contest_team_members m on m.team_id = t.id
                               join users u on u.id = m.user_id where t.contest_id = %s group by t.id""", (contest_id,))
    else:
        rows = conn.execute("""select id, coalesce(name, student_number) as name, null as members from users
                               where id = any(%s)""", (list(ids),))
    return {r["id"]: r for r in rows.fetchall()}


def _replayed(conn, c, t, user_id: int, started_at) -> list[scoring.Sub]:
    """A replay's finals for one problem: of the practice runs sent in its time, the two best on
    validation. Their times are moved into the contest's."""
    subs = _subs(conn.execute("""select id, %s as who, splits, received_at - %s + %s as received_at from submissions
                                 where user_id = %s and task_version_id = %s and contest_id is null
                                   and status = 'done' and counted and received_at between %s and %s""",
                              (REPLAY, started_at, c["start_at"], user_id, t["tv"], started_at,
                               started_at + (c["end_at"] - c["start_at"]))).fetchall())
    finals = scoring.auto_select_finals(subs, [], t["spec"]["direction"])
    return [s for s in subs if s.id in finals]


@router.get("/contests/{contest_id}/leaderboard")
def leaderboard(contest_id: int, as_student: bool = Query(default=False),
                user=Depends(current_user), conn=Depends(get_conn)):
    finalize_if_due(conn, contest_id)
    c = conn.execute("""select id, title, kind, start_at, end_at, freeze_at, finalized_at,
                               freeze_at is not null and freeze_at <= now() as frozen,
                               start_at > now() as upcoming
                        from contests where id = %s""", (contest_id,)).fetchone()
    if c is None:
        raise HTTPException(404, "no such contest")
    if c["upcoming"] and not is_setter(user):
        raise HTTPException(409, "the contest has not started")
    full = is_setter(user) and not as_student
    final = c["finalized_at"] is not None
    frozen = not final and c["frozen"] and not full
    tasks = _tasks(conn, contest_id)
    out = {r["participant_id"]: r["reason"] for r in conn.execute(
        "select participant_id, reason from contest_disqualified where contest_id = %s", (contest_id,)).fetchall()}

    replay = final and conn.execute("select started_at from replays where contest_id = %s and user_id = %s",
                                    (contest_id, user["id"])).fetchone()

    cells: dict[str, dict] = {}
    replayed: dict[str, scoring.Cell] = {}
    for t in tasks:
        q = f"""select s.id, {WHO} as who, s.received_at, s.splits from submissions s
                where s.contest_id = %s and s.task_version_id = %s and s.status = 'done' and s.counted
                  and {WHO} <> all(%s)"""
        args: list = [contest_id, t["tv"], list(out)]
        if final:
            q += " and exists (select 1 from selections x where x.contest_id = s.contest_id and x.submission_id = s.id)"
        elif frozen:
            q += " and s.received_at < %s"
            args.append(c["freeze_at"])
        split = "test" if final else "validation"
        subs = _subs(conn.execute(q, args).fetchall())
        rules = (split, t["min_by_split"][split], t["sc_by_split"][split], t["spec"]["direction"], c["start_at"])
        cells[t["task_id"]] = scoring.score_task(subs, *rules)
        if replay and (mine := _replayed(conn, c, t, user["id"], replay["started_at"])):
            replayed[t["task_id"]] = scoring.score_task(subs + mine, *rules)[REPLAY]

    who = {u for per_task in cells.values() for u in per_task}
    rows = scoring.rank([scoring.Row(u, {k: per_task[u] for k, per_task in cells.items() if u in per_task})
                         for u in who])
    names = _names(conn, contest_id, c["kind"], who | set(out))
    if replayed:
        row = scoring.rank([scoring.Row(REPLAY, replayed)])[0]
        row.rank = 1 + sum((r.total, -r.minutes) > (row.total, -row.minutes) for r in rows)
        rows.insert(row.rank - 1, row)
        names[REPLAY] = {"name": "Your replay"}
    me = team_of(conn, contest_id, user["id"]) if c["kind"] == "team" else user["id"]

    def person(i):
        n = names.get(i) or {}
        return {"id": i, "name": n.get("name"), "members": n.get("members"), "me": i in (me, REPLAY)}
    return {
        "mode": "final" if final else "frozen" if frozen else "live",
        "split": "test" if final else "validation", "kind": c["kind"],
        "tasks": [{"task_id": t["task_id"], "title": t["title"], "version": t["version"]} for t in tasks],
        "rows": [person(r.who) | {
            "rank": r.rank, "total": r.total, "minutes": r.minutes,
            "cells": {k: {"points": v.points, "minutes": v.minutes, "tries": v.tries} for k, v in r.cells.items()}}
            for r in rows],
        "disqualified": [person(i) | ({"reason": reason} if is_setter(user) or i == me else {})
                         for i, reason in out.items()],
    }


class Disqualification(BaseModel):
    reason: str = Field(min_length=1, max_length=500)


@router.put("/admin/contests/{contest_id}/disqualified/{participant}")
def disqualify(contest_id: int, participant: int, req: Disqualification,
               user=Depends(require_role("coach", "admin")), conn=Depends(get_conn)):
    """Takes a participant out of the ranking and out of everyone else's points; they can't submit
    any more. Undone with DELETE."""
    if not conn.execute(f"select 1 from submissions s where s.contest_id = %s and {WHO} = %s",
                        (contest_id, participant)).fetchone():
        raise HTTPException(404, "no such participant in this contest")
    conn.execute("""insert into contest_disqualified (contest_id, participant_id, reason, by_user) values (%s, %s, %s, %s)
                    on conflict (contest_id, participant_id) do update set reason = excluded.reason,
                        by_user = excluded.by_user, at = now()""", (contest_id, participant, req.reason, user["id"]))
    return {"participant": participant, "disqualified": True}


@router.delete("/admin/contests/{contest_id}/disqualified/{participant}")
def reinstate(contest_id: int, participant: int, user=Depends(require_role("coach", "admin")), conn=Depends(get_conn)):
    conn.execute("delete from contest_disqualified where contest_id = %s and participant_id = %s",
                 (contest_id, participant))
    return {"participant": participant, "disqualified": False}
