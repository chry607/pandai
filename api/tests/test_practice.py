"""Practice: hidden inputs go out, predictions come back, labels never do; and publishing."""
import io
import json
import os
import zipfile

import psycopg
import pytest


def test_practice_from_download_to_leaderboard(world):
    world.task("tab")
    ana, ben = world.user("ana"), world.user("ben")
    r = ana.post("/tasks/tab/hidden-inputs-link").json()
    assert r["splits"] == ["prevalidation", "validation"]             # test inputs stay on the judge
    export = world.modal.named("export_inputs")[0]
    assert export.args[2] == r["splits"]
    sid = ana.practise("tab").json()["id"]
    assert len(world.modal.named("export_inputs")) == 1               # made once
    call = world.modal.named("score_predictions")[0]
    assert call.args[0] == "tab" and call.args[2] == r["splits"]
    assert not world.modal.named("grade")                             # no student code on the judge
    world.modal.results[call.id] = {"verdict": "OK", "splits": {s: {"verdict": "OK", "raw": 0.85, "error": None}
                                                                for s in r["splits"]}}
    done = ana.get(f"/submissions/{sid}").json()
    assert (done["kind"], done["verdict"], done["wall_s"]) == ("predictions", "OK", 3)
    board = ben.get("/tasks/tab/leaderboard").json()
    rows = board["rows"]
    assert board["split"] == "validation"                             # no test scores before a contest is over
    assert [(x["name"], x["rank"], x["raw"], round(x["points"], 4), x["me"]) for x in rows] == [("ana", 1, 0.85, 79.3651, False)]
    assert world.sql("select count(*) as n from input_downloads where user_id = %s", ana.id)[0]["n"] == 2


def test_a_problem_is_cleared_at_the_reference_mark(world):
    """90% of the way from the baseline (0.6) to the reference (0.95): 0.915."""
    ana, ben, cat = (world.user(n) for n in ("ana", "ben", "cat"))
    cleared = lambda: {(r["user_id"], r["task_id"]) for r in world.sql("select user_id, task_id from cleared")}  # noqa: E731
    world.task("up")
    world.task("down", minimum=10.0, sc=5.0, direction="lower")       # lower is better: 5.5
    for person, task, raw in ((ana, "up", 0.92), (ben, "up", 0.91), (ana, "down", 5.6), (ben, "down", 5.4)):
        sid = person.practise(task).json()["id"]
        world.finish(sid, validation=raw)
        person.get(f"/submissions/{sid}")
    assert cleared() == {(ana.id, "up"), (ben.id, "down")}

    cid = world.contest(world.task("mock", opened=False), kind="team")
    world.team(cid, "Red", ana, cat)
    sid = ana.submit("mock", cid)
    world.finish(sid, validation=0.95)
    ana.get(f"/submissions/{sid}")
    assert len(cleared()) == 2                                        # not while the contest is on
    world.end(cid)
    ana.get(f"/contests/{cid}/leaderboard")                           # makes it final
    assert cleared() >= {(ana.id, "mock"), (cat.id, "mock")} and (ben.id, "mock") not in cleared()


def test_practising_a_problem_takes_it_out_of_contests(world):
    tv = world.task("tab")
    world.user("coach", "coach").post("/tasks/tab/hidden-inputs-link")
    world.contest(tv, start="1 hour", end="2 hours")                  # a setter's own test does not count
    world.sql("delete from contests")
    assert world.user("ana").post("/tasks/tab/hidden-inputs-link").status_code == 200
    with pytest.raises(psycopg.errors.CheckViolation, match="practised on tab"):
        world.contest(tv, start="1 hour", end="2 hours")
    with pytest.raises(psycopg.errors.CheckViolation):                # nor a newer version of it
        world.contest(world.task("tab"), start="1 hour", end="2 hours")


def test_no_practice_while_the_problem_is_in_a_contest(world):
    tv = world.task("tab")
    ana, coach = world.user("ana"), world.user("coach", "coach")
    cid = world.contest(tv, start="1 hour", end="2 hours")
    assert ana.post("/tasks/tab/hidden-inputs-link").status_code == 409
    assert ana.get("/tasks").json()["tasks"] == [] and ana.get("/tasks/tab").status_code == 404
    assert coach.post("/admin/tasks/tab/open").status_code == 409
    world.sql("update contests set start_at = now() - interval '2 hours' where id = %s", cid)
    assert ana.post("/tasks/tab/hidden-inputs-link").status_code == 409
    assert ana.get("/tasks/tab", params={"contest": cid}).status_code == 200
    world.end(cid)
    assert ana.post("/tasks/tab/hidden-inputs-link").status_code == 200


def test_after_its_contest_practice_includes_the_test_split(world):
    tv = world.task("tab", opened=False)
    ana = world.user("ana")
    cid = world.contest(tv)
    world.end(cid)
    ana.get(f"/contests/{cid}/leaderboard")                           # finalizes it
    r = ana.post("/tasks/tab/hidden-inputs-link").json()
    assert r["splits"] == ["prevalidation", "validation", "test"]
    ben = world.user("ben")
    for person, scores in ((ana, {"validation": 0.9, "test": 0.7}), (ben, {"validation": 0.8, "test": 0.75})):
        world.finish(person.practise("tab").json()["id"], **scores)
        person.get("/submissions")
    got = ana.get("/tasks/tab/leaderboard").json()                    # ranked on the hidden test data
    assert got["split"] == "test" and [(x["name"], x["raw"]) for x in got["rows"]] == [("ben", 0.75), ("ana", 0.7)]


def test_visibility_set_by_the_coach(world):
    ana = world.user("ana")
    world.task("now", test_visibility="after_submission")
    assert "test" in ana.post("/tasks/now/hidden-inputs-link").json()["splits"]
    cid = world.contest(world.task("never", opened=False, test_visibility="hidden"))
    world.end(cid)
    ana.get(f"/contests/{cid}/leaderboard")
    assert "test" not in ana.post("/tasks/never/hidden-inputs-link").json()["splits"]


def test_an_unopened_problem_does_not_exist_for_students(world):
    world.task("tab", opened=False)
    ana, coach = world.user("ana"), world.user("coach", "coach")
    assert ana.get("/tasks").json()["tasks"] == []
    assert ana.get("/tasks/tab").status_code == ana.post("/tasks/tab/hidden-inputs-link").status_code == 404
    r = coach.get("/tasks/tab")  # they see it, but the kit on Hugging Face is still private
    assert r.status_code == 409 and "pandai task kit" in r.json()["detail"] and not world.modal.named("release_kit")
    assert ana.post("/admin/tasks/tab/open").status_code == 403
    assert coach.post("/admin/tasks/tab/open").status_code == 200
    assert [c.args for c in world.modal.named("release_kit")] == [("tab",)]
    assert [t["id"] for t in ana.get("/tasks").json()["tasks"]] == ["tab"]


def test_an_interactive_problem_never_gives_its_hidden_data_away(world):
    tv = world.task("fog", interactive=True)
    r = world.user("ana").post("/tasks/fog/hidden-inputs-link")
    assert r.status_code == 409 and "pandai submit" in r.json()["detail"]
    world.contest(tv, start="1 hour", end="2 hours")  # which is why a contest can still have it


def test_an_interactive_problem_takes_the_file_with_its_score(world):
    world.task("fog", interactive=True)
    ana, ben, coach = world.user("ana"), world.user("ben"), world.user("coach", "coach")
    version = ana.get("/tasks").json()["tasks"][0]["version"]
    body = {"version": version, "size_bytes": 5, "sha256": "a" * 64, "wall_s": 1.4, "dev_score": 0.45305}
    for wrong, status in (({"dev_score": None}, 409), ({"version": "0" * 16}, 409), ({"size_bytes": 11 * 2**20}, 413)):
        assert ana.post("/tasks/fog/predictions", body | wrong).status_code == status
    infinite = json.dumps(body).replace("0.45305", "1e999")
    assert world.client.post("/tasks/fog/predictions", headers=ana.headers, content=infinite).status_code == 422

    slot = ana.post("/tasks/fog/predictions", body).json()
    sid, key = slot["id"], f"submissions/{slot['id']}/solution.py"
    assert (slot["upload_url"], slot["left"]) == (f"put:{key}", None)
    assert ana.post(f"/submissions/{sid}/submit").status_code == 409                  # nothing was uploaded yet
    assert ana.get("/submissions").json()["submissions"] == []
    world.bucket.files[key] = b"x = 1"
    assert ana.post(f"/submissions/{sid}/submit").json()["status"] == "done"
    assert world.modal.calls == []                                                    # the judge has no part in it
    got = ana.get(f"/submissions/{sid}").json()
    assert (got["kind"], got["verdict"], got["filename"], got["wall_s"]) == ("predictions", "OK", "solution.py", 1.4)
    assert got["splits"] == {"dev": {"verdict": "OK", "raw": 0.45305, "error": None}}
    assert coach.get(f"/submissions/{sid}/file").json()["url"] == f"get:{key}"
    assert ben.get(f"/submissions/{sid}").status_code == ben.get(f"/submissions/{sid}/file").status_code == 404
    assert coach.post(f"/admin/submissions/{sid}/rejudge").status_code == 409
    assert "already submitted" in ana.post("/tasks/fog/predictions", body).json()["detail"]
    assert ben.get("/tasks/fog/leaderboard").json()["rows"] == []                     # nobody can check that score
    with pytest.raises(psycopg.errors.CheckViolation, match="practised on fog"):      # Ana knows the problem now
        world.contest(world.sql("select max(id) as id from task_versions")[0]["id"], start="1 hour", end="2 hours")


def test_nobody_scores_themselves_where_the_judge_can(world):
    world.task("tab")
    ana = world.user("ana")
    version = ana.post("/tasks/tab/hidden-inputs-link").json()["version"]
    body = {"version": version, "size_bytes": 7, "sha256": "0" * 64}
    assert ana.post("/tasks/tab/predictions", body | {"dev_score": 1.0}).status_code == 409
    assert ana.post("/tasks/tab/predictions", body).status_code == 200


def test_predictions_need_the_hidden_inputs_of_that_version(world):
    world.task("tab")
    ana, ben = world.user("ana"), world.user("ben")
    old = ana.post("/tasks/tab/hidden-inputs-link").json()["version"]
    body = {"version": old, "size_bytes": 7, "sha256": "0" * 64}
    assert ben.post("/tasks/tab/predictions", body).status_code == 409        # Ben never downloaded them
    world.task("tab")                                                          # a new version is published
    assert ana.post("/tasks/tab/predictions", body).status_code == 200        # still scored on the old one
    assert ana.post("/tasks/tab/predictions", body | {"size_bytes": 51 * 2**20}).status_code == 422


def test_practice_has_no_submission_limit(world):
    world.task("tab")
    ana = world.user("ana")
    for n in range(35):
        r = ana.practise("tab", content=b"%d" % n).json()
        assert (r["left"], r["note"]) == (None, None)
        world.sql("update submissions set received_at = received_at - interval '20 minutes'")  # the rate limit stays
    assert "already submitted" in ana.practise("tab", content=b"1").json()["detail"]


def test_practice_scoring_ignores_the_budget_guard(world, monkeypatch):
    import quotas
    monkeypatch.setattr(quotas, "BUDGET_GUARD_USD", 0)
    world.task("tab")
    world.user("ana").practise("tab")
    assert len(world.modal.named("score_predictions")) == 1


def test_a_setter_may_grade_a_file_outside_contests(world):
    world.task("tab", opened=False)
    coach = world.user("coach", "coach")
    sid = coach.submit("tab")
    world.finish(sid, validation=0.9, test=0.8)
    assert coach.get(f"/submissions/{sid}").json()["splits"]["test"]["raw"] == 0.8


# ── publishing ────────────────────────────────────────────────────────────────

def publish(world, coach, result):
    content = package("tab", "Tab")
    job = coach.post("/admin/tasks/uploads", {"size_bytes": len(content)}).json()
    key = job["upload_url"].removeprefix("put:")
    world.bucket.files[key] = content
    assert coach.post(f"/admin/tasks/publish/{job['job_id']}").status_code == 200
    assert coach.get(f"/admin/tasks/publish/{job['job_id']}").json()["status"] == "running"
    world.modal.results[world.modal.named("publish_task")[-1].id] = result
    return job["job_id"], key


GOOD = {"ok": True, "task": "tab", "version": "0123456789abcdef", "hf_repo": "icaic-upd/icaic-tab", "hf_revision": "r1",
        "kit_zip": True, "statement": "# Tab", "spec": {"id": "tab", "title": "Tab", "entry": "solution.py", "gpu": False, "time_limit_s": 60,
                                  "direction": "higher"},
        "min_by_split": {"validation": 0.5}, "sc_by_split": {"validation": 0.9}, "reference_wall_s": 4.0}


def test_publishing_leaves_no_labels_in_r2_and_shows_students_nothing(world):
    ana, coach = world.user("ana"), world.user("coach", "coach")
    job, key = publish(world, coach, GOOD)
    assert coach.get(f"/admin/tasks/publish/{job}").json()["status"] == "published"
    assert key not in world.bucket.files                              # the package holds the labels
    assert world.sql("select statement from task_versions")[0]["statement"] == "# Tab"
    assert ana.get("/tasks").json()["tasks"] == []
    assert coach.post("/admin/tasks/tab/open").status_code == 200
    kit = coach.get("/tasks/tab").json()
    assert kit["kit_zip"] == "https://huggingface.co/datasets/icaic-upd/icaic-tab/resolve/r1/kit.zip"
    assert ana.post("/admin/tasks/uploads", {"size_bytes": 3}).status_code == 403


def test_the_ticker_finishes_a_publish_nobody_is_watching(world):
    import ticker
    coach = world.user("coach", "coach")
    _, key = publish(world, coach, {"ok": False, "problems": ["reference is not better than the baseline"]})
    ticker.tick()
    assert world.sql("select status from publish_jobs")[0]["status"] == "rejected"
    assert key not in world.bucket.files


def test_package_download_comes_from_the_labels_volume(world, monkeypatch):
    import dispatch
    coach, ana = world.user("coach", "coach"), world.user("ana")
    job, _ = publish(world, coach, GOOD)
    coach.get(f"/admin/tasks/publish/{job}")
    monkeypatch.setattr(dispatch, "package", lambda task, version: iter([b"PK", b"zip"]))
    r = coach.get("/admin/tasks/tab/package")
    assert (r.status_code, r.content) == (200, b"PKzip") and "tab-0123456789abcdef.zip" in r.headers["content-disposition"]
    assert ana.get("/admin/tasks/tab/package").status_code == 403

    def missing(*_):
        raise FileNotFoundError
        yield
    monkeypatch.setattr(dispatch, "package", missing)
    import storage
    monkeypatch.setattr(storage, "chunks", missing)
    assert coach.get("/admin/tasks/tab/package").status_code == 404


REST = ["grader.py", "baseline.py", "reference.py", "starter/solution.py", *(f"data/{d}/{k}/x.csv" for k in ("inputs", "labels") for d in (
    "public/dev", "private/prevalidation", "private/validation", "private/test"))]


def test_an_incomplete_package_is_refused_before_the_judge(world):
    import publish as p
    names = {"task.yaml", "statement.md", *REST}
    assert p._missing(names, "solution.py") == []
    assert p._missing(names - {"baseline.py", "data/private/test/labels/x.csv"} | {"data/private/test/labels/"}, "solution.py") == [
        "baseline.py", "data/private/test/labels/"]


def package(tid, title, statement="Solve it.", folder=""):
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr(f"{folder}task.yaml", f"id: {tid}\ntitle: {title}\n")
        z.writestr(f"{folder}statement.md", statement)
        for f in REST:
            z.writestr(folder + f, "x")
    return out.getvalue()


def start(world, coach, content, query=""):
    job = coach.post("/admin/tasks/uploads", {"size_bytes": len(content)}).json()
    world.bucket.files[job["upload_url"].removeprefix("put:")] = content
    return coach.post(f"/admin/tasks/publish/{job['job_id']}{query}"), job["job_id"]


def test_publishing_asks_before_it_replaces_or_repeats_a_problem(world):
    coach, ana = world.user("coach", "coach"), world.user("ana")
    tv = world.task("tab")
    world.sql("update task_versions set statement = 'Find the way.'")
    world.contest(tv, start="1 day", end="2 days", title="Mock 9")
    started = lambda: len(world.modal.named("publish_task"))  # noqa: E731

    r, job = start(world, coach, package("tab", "Tab"))
    assert r.status_code == 428 and "already published" in r.json()["detail"] and "Mock 9" in r.json()["detail"]
    assert started() == 0
    assert coach.post(f"/admin/tasks/publish/{job}?confirm=true").status_code == 200 and started() == 1

    r, _ = start(world, coach, package("new", " tAB "))
    assert r.status_code == 428 and "same title as tab" in r.json()["detail"]
    r, _ = start(world, coach, package("new", "Other", "Find the way.\n", folder="new/"))
    assert r.status_code == 428 and "same statement as tab" in r.json()["detail"]
    r, _ = start(world, coach, package("new", "Other"), "?update=tab")
    assert r.status_code == 409 and "not tab" in r.json()["detail"]
    for broken in (b"zip", package("new", "[1, 2]")):
        assert start(world, coach, broken)[0].status_code == 422
    assert start(world, coach, package("new", "Other"))[0].status_code == 200
    assert ana.post(f"/admin/tasks/publish/{job}").status_code == 403


def test_a_deleted_problem_is_gone_but_its_past_is_not(world):
    coach, ana = world.user("coach", "coach"), world.user("ana")
    tv = world.task("tab")
    assert ana.practise("tab").status_code == 200
    assert ana.delete("/admin/tasks/tab").status_code == 403
    assert coach.delete("/admin/tasks/tab").status_code == 200
    assert coach.delete("/admin/tasks/tab").status_code == 404
    assert ana.get("/tasks").json()["tasks"] == [] == coach.get("/tasks").json()["tasks"]
    assert ana.practise("tab").status_code == 404 and ana.get("/tasks/tab").status_code == 404
    assert world.sql("select count(*) as n from submissions")[0]["n"] == 1

    r, job = start(world, coach, package("tab", "Tab"))
    assert r.status_code == 428 and "brings that one back" in r.json()["detail"]
    assert coach.post("/admin/tasks/tab/restore").status_code == 200
    assert coach.post("/admin/tasks/tab/restore").status_code == 404
    assert ana.get("/tasks").json()["tasks"] == [] and len(coach.get("/tasks").json()["tasks"]) == 1    # back, but hidden
    with pytest.raises(Exception, match="practised"):                                 # the rule outlives the deletion
        world.contest(tv)


def test_after_30_days_a_deleted_problem_is_gone_for_good(world):
    from db import connect
    from publish import purge_deleted
    coach, ana = world.user("coach", "coach"), world.user("ana")
    for t in ("unused", "used", "recent", "live"):
        world.task(t, opened=t == "used")
    world.sql("update tasks set kit_public_at = null")
    assert ana.practise("used").status_code == 200
    for t in ("unused", "used", "recent"):
        assert coach.delete(f"/admin/tasks/{t}").status_code == 200
    world.sql("insert into posts (user_id, title, body, task_id) values (1, 'Hi', 'About it', 'unused')")
    world.sql("insert into problem_notes (user_id, task_id, saved) values (2, 'unused', true)")
    world.sql("insert into plans (title, created_by) values ('Plan', 1)")
    world.sql("insert into plan_tasks (plan_id, task_id, position) values (1, 'unused', 1)")
    world.sql("update tasks set updated_at = now() - interval '29 days 23 hours' where id = 'recent'")
    world.sql("update tasks set updated_at = now() - interval '30 days' where id <> 'recent'")  # 'live' too: only old
    with connect() as conn:
        assert purge_deleted(conn) == ["unused"]
    assert [r["id"] for r in world.sql("select id from tasks order by id")] == ["live", "recent", "used"]
    assert world.sql("select task_id from posts") == [{"task_id": None}]
    assert world.sql("select count(*) as n from submissions")[0]["n"] == 1
    assert coach.post("/admin/tasks/unused/restore").status_code == 404
    assert coach.post("/admin/tasks/used/restore").status_code == 404      # its rows are there, for the results only
    assert coach.post("/admin/tasks/recent/restore").status_code == 200


def test_a_problem_in_a_contest_that_is_not_over_stays(world):
    coach = world.user("coach", "coach")
    cid = world.contest(world.task("tab", opened=False))
    r = coach.delete("/admin/tasks/tab")
    assert r.status_code == 409 and "Mock" in r.json()["detail"]
    world.sql("update contests set finalized_at = now(), end_at = now() where id = %s", cid)
    assert coach.delete("/admin/tasks/tab").status_code == 200


def test_a_large_package_is_not_loaded_to_look_into_it(monkeypatch):
    import storage
    out, asked = io.BytesIO(), []
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("data/private/big.bin", os.urandom(4 * 2**20))
        z.writestr("task.yaml", "id: tab\ntitle: Tab\n")
        for f in ["statement.md", *REST]:
            z.writestr(f, "x")
    content = out.getvalue()

    class R2:
        def get_object(self, Bucket, Key, Range):
            a, b = map(int, Range.removeprefix("bytes=").split("-"))
            asked.append(b + 1 - a)
            return {"Body": io.BytesIO(content[a:b + 1])}
    monkeypatch.setattr(storage, "client", R2)
    monkeypatch.setenv("R2_BUCKET", "b")
    import publish as p
    assert p._look_inside("k", len(content)) == ("tab", "Tab", "x") and sum(asked) < 2**20
