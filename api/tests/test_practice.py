"""Practice: hidden inputs go out, predictions come back, labels never do; and publishing."""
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
    rows = ben.get("/tasks/tab/leaderboard").json()["rows"]
    assert [(x["name"], x["rank"], x["raw"], round(x["points"], 4), x["me"]) for x in rows] == [("ana", 1, 0.85, 79.3651, False)]
    assert world.sql("select count(*) as n from input_downloads where user_id = %s", ana.id)[0]["n"] == 2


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
    assert r.status_code == 409 and "icaic task kit" in r.json()["detail"] and not world.modal.named("release_kit")
    assert ana.post("/admin/tasks/tab/open").status_code == 403
    assert coach.post("/admin/tasks/tab/open").status_code == 200
    assert [c.args for c in world.modal.named("release_kit")] == [("tab",)]
    assert [t["id"] for t in ana.get("/tasks").json()["tasks"]] == ["tab"]


def test_interactive_problems_are_scored_at_home_only(world):
    tv = world.task("fog", interactive=True)
    r = world.user("ana").post("/tasks/fog/hidden-inputs-link")
    assert r.status_code == 409 and "icaic test" in r.json()["detail"]
    with pytest.raises(psycopg.errors.CheckViolation, match="interactive"):
        world.contest(tv)


def test_predictions_need_the_hidden_inputs_of_that_version(world):
    world.task("tab")
    ana, ben = world.user("ana"), world.user("ben")
    old = ana.post("/tasks/tab/hidden-inputs-link").json()["version"]
    body = {"version": old, "size_bytes": 7, "sha256": "0" * 64}
    assert ben.post("/tasks/tab/predictions", body).status_code == 409        # Ben never downloaded them
    world.task("tab")                                                          # a new version is published
    assert ana.post("/tasks/tab/predictions", body).status_code == 200        # still scored on the old one
    assert ana.post("/tasks/tab/predictions", body | {"size_bytes": 51 * 2**20}).status_code == 422


def test_practice_limits(world, monkeypatch):
    import quotas
    monkeypatch.setattr(quotas, "MAX_PRACTICE", 2)
    world.task("tab")
    ana = world.user("ana")
    assert ana.practise("tab", content=b"1").json()["left"] == 1
    assert "already submitted" in ana.practise("tab", content=b"1").json()["detail"]
    ana.practise("tab", content=b"2")
    assert "all 2" in ana.practise("tab", content=b"3").json()["detail"]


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
    job = coach.post("/admin/tasks/uploads", {"size_bytes": 3}).json()
    key = job["upload_url"].removeprefix("put:")
    world.bucket.files[key] = b"zip"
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
