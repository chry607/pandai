"""Contests over the API: limits, picks, freeze, teams, finalization, disqualification, budget."""
import threading

import pytest


def board(person, cid, **params):
    r = person.get(f"/contests/{cid}/leaderboard", params=params)
    assert r.status_code == 200, r.text
    return r.json()


def standing(b):
    return {r["name"]: (r["rank"], round(r["total"], 4)) for r in b["rows"]}


@pytest.fixture
def mock(world):
    """One running contest with one CPU problem and two students."""
    tv = world.task("tab", opened=False)
    return world, world.contest(tv), world.user("ana"), world.user("ben"), world.user("coach", "coach")


# ── submitting ────────────────────────────────────────────────────────────────

def test_a_submission_is_graded_and_its_test_score_stays_hidden(mock):
    world, cid, ana, _, coach = mock
    sid = ana.submit("tab", cid)
    grade = world.modal.named("grade")[0]
    assert grade.args[0] == "tab" and grade.args[2] == {"solution.py": b"x = 1"}
    assert ana.get(f"/submissions/{sid}").json()["status"] == "running"
    world.finish(sid, validation=0.8, test=0.123)
    seen = ana.get(f"/submissions/{sid}")
    assert seen.json()["splits"]["validation"]["raw"] == 0.8
    assert "test" not in seen.json()["splits"] and "0.123" not in seen.text
    assert coach.get(f"/submissions/{sid}").json()["splits"]["test"]["raw"] == 0.123


def test_only_inside_the_contest_window(world):
    tv = world.task("tab", opened=False)
    ana = world.user("ana")
    assert ana.create("tab", world.contest(tv, start="1 hour")).status_code == 409
    assert ana.create("tab", world.contest(tv, start="-9 hours", end="-1 hour")).status_code == 409
    assert "open for practice yet" in ana.create("tab").json()["detail"]
    world.task("opened")
    assert "newest pandai" in ana.create("opened").json()["detail"]  # practice never runs on the judge
    assert ana.create("nope", world.contest(tv)).status_code == 404


def test_the_running_contest_is_found_from_the_problem(world):
    tv = world.task("tab", opened=False)
    ana = world.user("ana")
    cid = world.contest(tv)
    world.task("tab", opened=False)                              # republished: the contest keeps its version
    kit = ana.get("/tasks/tab").json()
    assert kit["contest_id"] == cid
    assert ana.create("tab").json()["contest_id"] == cid
    assert world.sql("select task_version_id as v from submissions")[0]["v"] == tv
    world.contest(tv)
    assert "contests 1 and 2" in ana.create("tab", content=b"2").json()["detail"]
    assert ana.create("tab", cid, b"2").status_code == 200


def test_size_and_file_type_limits(mock):
    world, cid, ana, *_ = mock
    assert ana.create("tab", cid, filename="solution.zip").status_code == 400
    big = ana.post("/submissions", {"task_id": "tab", "contest_id": cid, "filename": "solution.py",
                                    "size_bytes": 11 * 2**20, "sha256": "0" * 64})
    assert big.status_code == 413


def test_an_upload_that_is_not_what_was_announced_is_refused(mock):
    world, cid, ana, *_ = mock
    r = ana.create("tab", cid, b"x = 1").json()
    world.bucket.files[f"submissions/{r['id']}/solution.py"] = b"x = 2"   # same size, other content
    assert ana.post(f"/submissions/{r['id']}/submit").status_code == 409
    world.bucket.files.clear()
    assert ana.post(f"/submissions/{r['id']}/submit").status_code == 409
    assert world.modal.calls == []


def test_duplicates_cost_nothing_and_the_cap_ignores_crashes(mock):
    world, cid, ana, *_ = mock
    world.sql("update contests set cap_cpu = 2 where id = %s", cid)
    first = ana.submit("tab", cid, b"a")
    dup = ana.create("tab", cid, b"a")
    assert dup.status_code == 409 and "already submitted" in dup.json()["detail"]
    world.finish(first, "Crash")
    ana.get(f"/submissions/{first}")
    world.finish(ana.submit("tab", cid, b"a"))                  # the crash did not count: same file is fine
    world.finish(ana.submit("tab", cid, b"b"), "RE")            # a failing solution counts
    ana.get("/submissions")
    over = ana.create("tab", cid, b"c")
    assert over.status_code == 409 and "all 2 submissions" in over.json()["detail"]


def test_gpu_problems_have_their_own_cap(world):
    cid = world.contest(world.task("gpu", opened=False, gpu=True), cap_gpu=1, cap_cpu=9)
    ana = world.user("ana")
    assert ana.create("gpu", cid).json()["left"] == 0
    ana.submit("gpu", cid)
    assert ana.create("gpu", cid, b"y").status_code == 409


def test_two_running_at_once_and_a_rate_limit(mock):
    world, cid, ana, *_ = mock
    ana.submit("tab", cid, b"1")
    ana.submit("tab", cid, b"2")
    assert "being graded" in ana.create("tab", cid, b"3").json()["detail"]
    world.sql("""insert into submissions (id, user_id, task_id, task_version_id, filename, size_bytes, sha256, r2_key, status)
                 select gen_random_uuid(), %s, 'tab', 1, 'x', 1, i::text, 'k', 'uploading' from generate_series(1, 20) i""", ana.id)
    assert ana.create("tab", cid, b"4").status_code == 429


def test_parallel_submits_cannot_both_take_the_last_slot(mock):
    world, cid, ana, *_ = mock
    world.sql("update contests set cap_cpu = 1 where id = %s", cid)
    ids = [ana.create("tab", cid, c).json()["id"] for c in (b"1", b"2")]
    codes = []
    threads = [threading.Thread(target=lambda i=i: codes.append(ana.post(f"/submissions/{i}/submit").status_code)) for i in ids]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(codes) == [200, 409]
    assert len(world.modal.named("grade")) == 1


# ── who sees what ─────────────────────────────────────────────────────────────

def test_only_the_author_and_setters_open_a_submission(mock):
    world, cid, ana, ben, coach = mock
    sid = ana.submit("tab", cid)
    for path in (f"/submissions/{sid}", f"/submissions/{sid}/file"):
        assert ben.get(path).status_code == 404
        assert ana.get(path).status_code == coach.get(path).status_code == 200
        assert world.client.get(path).status_code == 401
    assert ben.post(f"/admin/submissions/{sid}/rejudge").status_code == 403
    assert ben.get("/submissions").json()["submissions"] == []


def test_errors_show_for_prevalidation_only(mock):
    world, cid, ana, _, coach = mock
    sid = ana.submit("tab", cid)
    call = world.sql("select modal_call_id as c from submissions")[0]["c"]
    row = lambda v, e: {"verdict": v, "raw": None, "error": e}  # noqa: E731
    world.modal.results[call] = {"verdict": "PE", "error": "x", "traceback": "t" * 9000, "wall_s": 1, "peak_rss_mb": 1,
                                 "splits": {"prevalidation": row("PE", "pre message"), "validation": row("PE", "val secret"),
                                            "test": row("PE", "test secret")}}
    r = ana.get(f"/submissions/{sid}")
    assert r.json()["verdict"] == "PE" and r.json()["error"] == "pre message"
    assert "secret" not in r.text and len(r.json()["traceback"]) == 2500
    assert (r.json()["wall_s"], r.json()["peak_mb"]) == (10, 256)      # rounded up once hidden data was scored
    r = coach.get(f"/submissions/{sid}")
    assert "val secret" in r.text and (r.json()["wall_s"], r.json()["peak_mb"]) == (1, 1)


def test_a_failure_on_the_hidden_split_alone_is_not_given_away(mock):
    world, cid, ana, *_ = mock
    sid = ana.submit("tab", cid)
    call = world.sql("select modal_call_id as c from submissions")[0]["c"]
    ok = {"verdict": "OK", "raw": 0.8, "error": None}
    world.modal.results[call] = {"verdict": "PE", "error": "test: bad", "wall_s": 1, "peak_rss_mb": 1, "splits": {
        "prevalidation": ok, "validation": ok, "test": {"verdict": "PE", "raw": None, "error": "bad"}}}
    r = ana.get(f"/submissions/{sid}").json()
    assert (r["verdict"], r["error"], sorted(r["splits"])) == ("OK", None, ["prevalidation", "validation"])


# ── final picks and standings ─────────────────────────────────────────────────

def graded(world, person, cid, content, minutes=None, **raw):
    sid = person.submit("tab", cid, content)
    world.finish(sid, **raw)
    assert person.get(f"/submissions/{sid}").json()["status"] == "done"
    if minutes is not None:
        world.sql("""update submissions s set received_at = c.start_at + make_interval(mins => %s) from contests c
                     where c.id = s.contest_id and s.id = %s""", minutes, sid)
    return sid


def test_final_standings_use_the_picks_and_fill_the_rest(mock):
    world, cid, ana, ben, coach = mock
    # Ana's better test score sits behind a worse validation score: she has to pick it herself.
    low = graded(world, ana, cid, b"1", 10, validation=0.70, test=0.90)
    graded(world, ana, cid, b"2", 20, validation=0.80, test=0.70)
    graded(world, ana, cid, b"3", 30, validation=0.75, test=0.65)
    # Ben picks nothing: his two best validation scores count, not the 0.99 on test.
    graded(world, ben, cid, b"4", 10, validation=0.61, test=0.99)
    graded(world, ben, cid, b"5", 20, validation=0.85, test=0.85)
    graded(world, ben, cid, b"6", 30, validation=0.84, test=0.60)
    pick = {"task_id": "tab", "submission_ids": [low]}
    assert ana.put(f"/contests/{cid}/selections", pick).status_code == 200
    assert ben.put(f"/contests/{cid}/selections", pick).status_code == 400     # not Ben's
    assert board(ana, cid)["mode"] == "live"

    world.end(cid)
    assert ana.put(f"/contests/{cid}/selections", pick).status_code == 409     # locked
    final = board(ana, cid)
    # Reference 0.915 is the top: Ana 0.90 → 95.2381, Ben 0.85 → 79.3651
    assert (final["mode"], final["split"]) == ("final", "test")
    assert standing(final) == {"ana": (1, 95.2381), "ben": (2, 79.3651)}
    assert final["rows"][0]["me"] and not final["rows"][1]["me"]
    assert final["rows"][0]["cells"]["tab"]["raw"] == 0.90 and final["rows"][1]["cells"]["tab"]["rank"] == 2
    # A problem that never shows its test scores keeps them to itself: the order only.
    world.sql("update task_versions set spec = spec || '{\"test_visibility\": \"hidden\"}'")
    assert [r["cells"]["tab"]["raw"] for r in board(ana, cid)["rows"]] == [None, None]
    assert [r["cells"]["tab"]["rank"] for r in board(ana, cid)["rows"]] == [1, 2]
    assert board(coach, cid)["rows"][0]["cells"]["tab"]["raw"] == 0.90
    world.sql("update task_versions set spec = spec - 'test_visibility'")
    # Finalizing opened the problem and its test scores (after_date).
    assert world.sql("select open_at is not null as o from tasks")[0]["o"]
    assert ana.get(f"/submissions/{low}").json()["splits"]["test"]["raw"] == 0.90


def test_a_replay_is_ranked_among_the_final_standings(mock):
    world, cid, ana, ben, _ = mock
    graded(world, ana, cid, b"1", 10, validation=0.80, test=0.80)
    graded(world, ben, cid, b"2", 20, validation=0.70, test=0.70)
    world.end(cid)
    official = standing(board(ana, cid))
    dan = world.user("dan")

    def practised(content, minutes, **raw):
        sid = dan.practise("tab", content=content).json()["id"]
        world.finish(sid, **raw)
        dan.get(f"/submissions/{sid}")
        world.sql("""update submissions set received_at = (select started_at from replays) + make_interval(mins => %s)
                     where id = %s""", minutes, sid)

    world.sql("insert into replays (contest_id, user_id, started_at) values (%s, %s, now() - interval '9 hours')", cid, dan.id)
    assert standing(board(dan, cid)) == official                               # nothing sent yet
    practised(b"early", -5, validation=0.90, test=0.90)                        # before it started
    practised(b"late", 6 * 60 + 5, validation=0.90, test=0.90)                 # after its six hours
    practised(b"a", 5, validation=0.79, test=0.75)
    practised(b"b", 15, validation=0.78, test=0.65)
    practised(b"c", 25, validation=0.62, test=0.88)                            # not one of its two finals
    b = board(dan, cid)
    assert [(r["name"], r["rank"], r["me"]) for r in b["rows"]] == [("ana", 1, False), ("Your virtual mock", 2, True), ("ben", 2, False)]
    assert b["rows"][1]["minutes"] == pytest.approx(5)
    assert standing(board(ana, cid)) == official                               # only Dan sees it

    # A replay better than everyone does not lower the official points.
    world.sql("update submissions set splits = jsonb_set(splits, '{test,raw}', '0.99') where user_id = %s", dan.id)
    b = board(dan, cid)
    assert (b["rows"][0]["name"], b["rows"][0]["total"]) == ("Your virtual mock", 100)
    assert {k: v for k, v in standing(b).items() if k != "Your virtual mock"} == official


def test_a_virtual_mock_has_the_limits_of_the_mock(mock):
    world, cid, ana, *_ = mock
    graded(world, ana, cid, b"1", 10, validation=0.80, test=0.80)
    world.end(cid)
    board(ana, cid)                                                              # final: its problem opens
    world.sql("update contests set cap_cpu = 2 where id = %s", cid)
    dan = world.user("dan")

    def send(content, score):
        r = dan.practise("tab", content=content).json()
        world.finish(r["id"], validation=score, test=score)
        dan.get(f"/submissions/{r['id']}")
        return r

    assert send(b"a", 0.60)["note"] is None                                      # before it: plain practice
    world.sql("insert into replays (contest_id, user_id) values (%s, %s)", cid, dan.id)
    first = send(b"a", 0.60)                                                     # and the same file may be sent again
    assert first["left"] == 1 and "1 submission left" in first["note"]
    assert "already submitted" in dan.practise("tab", content=b"a").json()["detail"]
    assert "0 submissions left" in send(b"b", 0.70)["note"]
    row = {r["name"]: r for r in board(dan, cid)["rows"]}["Your virtual mock"]
    assert "practice only" in send(b"c", 0.95)["note"]                           # taken, but it doesn't count here
    assert {r["name"]: r for r in board(dan, cid)["rows"]}["Your virtual mock"] == row
    assert row["cells"]["tab"]["tries"] == 2
    assert dan.get("/tasks/tab/leaderboard").json()["rows"][0]["raw"] == 0.95
    world.sql("update replays set started_at = started_at - interval '9 hours'")  # over: no limit any more
    assert send(b"d", 0.50)["note"] is None


def test_no_code_runs_on_the_judge_in_a_virtual_mock(mock):
    world, cid, ana, *_ = mock
    graded(world, ana, cid, b"1", 10, validation=0.80, test=0.80)
    world.end(cid)
    board(ana, cid)
    dan, setter = world.user("dan"), world.user("setter", role="coach")
    for who in (dan, setter):
        world.sql("insert into replays (contest_id, user_id) values (%s, %s)", cid, who.id)
    runs = len(world.modal.named("grade"))
    for who, code in ((dan, b"d"), (setter, b"s")):
        assert who.create("tab", content=code).status_code == 409                # nobody can send code to it
        world.finish(who.practise("tab", content=code).json()["id"], validation=0.7, test=0.7)
    assert "virtual mock is on" in setter.create("tab").json()["detail"]
    assert len(world.modal.named("grade")) == runs                               # only their outputs are scored there
    assert len(world.modal.named("score_predictions")) == 2
    world.sql("update replays set started_at = started_at - interval '9 hours'")  # over: a setter may test again
    assert setter.create("tab").status_code == 200


def test_no_answer_reveals_the_reference_score(mock):
    world, cid, ana, *_ = mock
    world.sql("""update task_versions set sc_by_split = '{"validation": 0.987654, "test": 0.987654}'""")
    sid = graded(world, ana, cid, b"1", validation=0.8, test=0.8)
    world.end(cid)
    texts = [ana.get(p).text for p in (f"/contests/{cid}/leaderboard", f"/submissions/{sid}", "/tasks", "/tasks/tab",
                                       "/tasks/tab/leaderboard", "/submissions")]
    assert not any("987654" in t or "sc_by" in t for t in texts)


def test_freeze(mock):
    world, cid, ana, ben, coach = mock
    graded(world, ana, cid, b"1", 10, validation=0.8, test=0.8)
    world.sql("update contests set freeze_at = now() - interval '1 minute' where id = %s", cid)
    late = graded(world, ben, cid, b"2", validation=0.9, test=0.9)
    b = board(ben, cid)
    assert b["mode"] == "frozen" and list(standing(b)) == ["ana"]
    assert ben.get(f"/submissions/{late}").json()["splits"]["validation"]["raw"] == 0.9   # own results still show
    assert list(standing(board(coach, cid))) == ["ben", "ana"]
    assert list(standing(board(coach, cid, as_student=True))) == ["ana"]
    # Received before the freeze but graded after it: it belongs on the frozen board.
    world.sql("update submissions set received_at = now() - interval '5 minutes' where id = %s", late)
    assert list(standing(board(ana, cid))) == ["ben", "ana"]


def test_finalizing_waits_for_running_and_late_uploads(mock):
    world, cid, ana, *_ = mock
    sid = ana.submit("tab", cid)
    pending = ana.create("tab", cid, b"2").json()["id"]
    world.sql("update contests set end_at = now() - interval '1 minute' where id = %s", cid)
    assert ana.create("tab", cid, b"3").status_code == 409
    assert board(ana, cid)["mode"] == "live"
    assert ana.post(f"/submissions/{pending}/submit").status_code == 200         # started before the end
    world.end(cid)
    world.finish(sid, validation=0.8, test=0.8)
    assert board(ana, cid)["mode"] == "live"                                     # one still running
    world.finish(pending, validation=0.7, test=0.7)
    assert board(ana, cid)["mode"] == "final"


def test_disqualification_recomputes_everyone(mock):
    world, cid, ana, ben, coach = mock
    graded(world, ana, cid, b"1", 10, validation=0.8, test=0.85)
    graded(world, ben, cid, b"2", 10, validation=0.9, test=0.95)     # above the Reference: he is the 100
    world.end(cid)
    before = board(coach, cid)
    assert standing(before) == {"ben": (1, 100.0), "ana": (2, 71.4286)}
    path = f"/admin/contests/{cid}/disqualified/{ben.id}"
    assert ana.put(path, {"reason": "no"}).status_code == 403
    for _ in range(2):                                               # doing it twice changes nothing
        assert coach.put(path, {"reason": "shared code"}).status_code == 200
        after = board(ana, cid)
        assert standing(after) == {"ana": (1, 79.3651)}
        assert [d["name"] for d in after["disqualified"]] == ["ben"] and "shared code" not in str(after)
    assert board(ben, cid)["disqualified"][0]["reason"] == "shared code"
    assert coach.delete(path).status_code == 200
    assert board(coach, cid) == before
    assert coach.put(f"/admin/contests/{cid}/disqualified/999", {"reason": "x"}).status_code == 404


def test_a_disqualified_participant_cannot_submit(mock):
    world, cid, ana, _, coach = mock
    ana.submit("tab", cid)
    coach.put(f"/admin/contests/{cid}/disqualified/{ana.id}", {"reason": "x"})
    assert ana.create("tab", cid, b"2").status_code == 403


def test_rejudge_reopens_and_refinalizes_the_contest(mock):
    world, cid, ana, _, coach = mock
    first = graded(world, ana, cid, b"1", 10, validation=0.9, test=0.7)
    graded(world, ana, cid, b"2", 20, validation=0.8, test=0.8)
    third = graded(world, ana, cid, b"3", 30, validation=0.7, test=0.915)
    world.end(cid)
    assert standing(board(ana, cid)) == {"ana": (1, 63.4921)}        # 0.8, from the two best on validation
    assert coach.post(f"/admin/submissions/{first}/rejudge").status_code == 200
    assert board(ana, cid)["mode"] == "live"
    world.finish(first, "RE")
    assert standing(board(ana, cid)) == {"ana": (1, 100.0)}          # the third submission moved up
    assert {str(r["submission_id"]) for r in world.sql("select submission_id from selections")} >= {third}


# ── official and out of competition ───────────────────────────────────────────

def rating(world):
    return {r["name"]: r["rating"] for r in world.sql(
        "select name, rating from user_ratings join users on id = user_id")}


def test_out_of_competition_changes_nothing_for_anyone(mock):
    world, cid, ana, ben, coach = mock
    graded(world, ana, cid, b"1", 10, validation=0.80, test=0.80)
    graded(world, ben, cid, b"2", 20, validation=0.70, test=0.70)
    before = standing(board(ana, cid))
    dan = world.user("dan")
    world.sql("insert into contest_entries (contest_id, participant_id, official) values (%s, %s, false)", cid, dan.id)
    graded(world, dan, cid, b"3", 5, validation=0.75, test=0.99)
    graded(world, coach, cid, b"4", 5, validation=0.94, test=0.94)      # a setter: * without asking for it
    for _ in range(2):                                                  # live, then final
        b = board(ana, cid)
        assert {k: v for k, v in standing(b).items() if k in ("ana", "ben")} == before
        assert {r["name"]: r["official"] for r in b["rows"]} == {"ana": True, "ben": True, "dan": False, "coach": False}
        assert standing(b)["coach"] == (1, 100)                         # better than everyone, and nobody lost a point
        world.end(cid)
    # On test: ana 63.4921, ben 31.746 as before; dan's 0.99 is a 100 of his own.
    assert {(r["name"], r["rank"]) for r in b["rows"]} == {("coach", 1), ("dan", 1), ("ana", 1), ("ben", 2)}
    assert set(rating(world)) == {"ana", "ben"}


def test_a_setter_decides_who_is_official(mock):
    world, cid, ana, ben, coach = mock
    graded(world, ana, cid, b"1", 10, validation=0.8, test=0.8)
    graded(world, ben, cid, b"2", 20, validation=0.7, test=0.7)
    graded(world, coach, cid, b"3", 20, validation=0.7, test=0.7)
    world.end(cid)
    first = board(ana, cid)
    was = rating(world)
    path = f"/admin/contests/{cid}/official/{ana.id}"
    assert ben.put(path, {"official": False}).status_code == 403
    assert coach.put(path, {"official": False}).status_code == 200
    b = board(ben, cid)
    assert [(r["name"], r["official"], r["rank"]) for r in b["rows"]][:2] == [("ana", False, 1), ("ben", True, 1)]
    assert rating(world) == {}                                          # one person alone moves no rating
    assert coach.put(path, {"official": True}).status_code == 200
    assert board(ana, cid) == first and rating(world) == was
    assert coach.put(f"/admin/contests/{cid}/official/{coach.id}", {"official": True}).status_code == 409
    assert coach.put(f"/admin/contests/{cid}/official/999", {"official": True}).status_code == 404


def test_ratings_follow_every_correction(world):
    ana, ben, cai = (world.user(n) for n in ("ana", "ben", "cai"))
    coach = world.user("coach", "coach")
    cids, first = [], {}
    for n in range(2):
        cid = world.contest(world.task("tab", opened=False))
        for i, (p, score) in enumerate(((ana, 0.9), (ben, 0.8), (cai, 0.7))):
            first[p.name, n] = graded(world, p, cid, f"{n}{i}".encode(), 10, validation=score, test=score)
        world.end(cid)
        assert board(ana, cid)["mode"] == "final"
        cids.append(cid)
    both = rating(world)
    assert both["ana"] > both["ben"] > both["cai"] and sum(both.values()) == pytest.approx(4500, abs=2)
    rows = world.sql("select contest_id, before, after from ratings where user_id = %s order by contest_id", ana.id)
    assert [r["before"] for r in rows] == [1500, rows[0]["after"]]      # the second starts where the first ended

    # Ana's first result falls: both contests are worked out again.
    assert coach.put(f"/admin/contests/{cids[0]}/disqualified/{ana.id}", {"reason": "x"}).status_code == 200
    assert rating(world)["ana"] < both["ana"]
    assert coach.delete(f"/admin/contests/{cids[0]}/disqualified/{ana.id}").status_code == 200
    assert rating(world) == both
    coach.post(f"/admin/submissions/{first['ana', 0]}/rejudge")
    world.finish(first["ana", 0], validation=0.65, test=0.65)
    assert board(ana, cids[0])["mode"] == "final"
    assert rating(world)["ana"] < both["ana"]


def test_some_contests_are_not_rated(mock):
    world, cid, ana, ben, _ = mock
    world.sql("update contests set rated = false")
    graded(world, ana, cid, b"1", 10, validation=0.8, test=0.8)
    graded(world, ben, cid, b"2", 20, validation=0.7, test=0.7)
    world.end(cid)
    assert board(ana, cid)["mode"] == "final" and rating(world) == {}


def test_everyone_hears_their_result_once(mock):
    world, cid, ana, ben, coach = mock
    world.sql("update users set prefs = '{\"mute\": [\"contest\"]}' where id = %s", ben.id)
    sid = graded(world, ana, cid, b"1", 10, validation=0.8, test=0.8)
    graded(world, ben, cid, b"2", 20, validation=0.7, test=0.7)
    graded(world, coach, cid, b"3", 20, validation=0.9, test=0.9)
    world.end(cid)
    board(ana, cid)
    told = lambda: {r["user_id"]: r["text"] for r in world.sql("select user_id, text from notifications")}  # noqa: E731
    mine = told()
    assert mine == dict.fromkeys((ana.id, coach.id), "The results of Mock are out.")   # ben muted it
    world.sql("update notifications set read_at = now()")
    coach.post(f"/admin/submissions/{sid}/rejudge")
    world.finish(sid, validation=0.8, test=0.8)
    assert board(ana, cid)["mode"] == "final" and told() == mine
    assert not world.sql("select 1 from notifications where read_at is null")   # the same result is no news


def test_names_never_give_away_the_student_number(world):
    ana = world.user("ana")
    tv = world.task("tab", opened=False)
    cid = world.contest(tv)
    world.sql("update users set name = null, student_number = '202400001' where id = %s", ana.id)
    graded(world, ana, cid, b"1", 10, validation=0.8, test=0.8)
    assert [r["name"] for r in board(ana, cid)["rows"]] == [f"Student {ana.id}"]
    world.sql("update users set handle = 'ana_r' where id = %s", ana.id)
    assert [r["name"] for r in board(ana, cid)["rows"]] == ["ana_r"]


# ── teams ─────────────────────────────────────────────────────────────────────

@pytest.fixture
def teams(world):
    tv = world.task("tab", opened=False)
    cid = world.contest(tv, kind="team", cap_cpu=2)
    a, b, c, solo = (world.user(n) for n in ("ana", "ben", "cai", "solo"))
    # Ids collide on purpose: team 1 and user 1 must never be mistaken for each other.
    return world, cid, (a, b, c, solo), world.team(cid, "Red", b, c), world.team(cid, "Blue", a)


def test_a_team_is_one_participant(teams):
    world, cid, (a, b, c, solo), red, blue = teams
    one = b.submit("tab", cid, b"1")
    assert "already submitted" in c.create("tab", cid, b"1").json()["detail"]
    two = c.submit("tab", cid, b"2")
    assert "your team has used all 2" in b.create("tab", cid, b"3").json()["detail"]
    assert solo.create("tab", cid).status_code == 403
    # Teammates open each other's submissions; the other team does not.
    assert c.get(f"/submissions/{one}").status_code == 200
    assert a.get(f"/submissions/{one}").status_code == 404
    world.finish(one, validation=0.7, test=0.7)
    world.finish(two, validation=0.8, test=0.8)
    b.get(f"/submissions/{one}"), b.get(f"/submissions/{two}")
    assert b.put(f"/contests/{cid}/selections", {"task_id": "tab", "submission_ids": [two]}).status_code == 200
    rows = board(b, cid)["rows"]
    assert [(r["name"], r["members"], r["me"], r["cells"]["tab"]["tries"]) for r in rows] == [("Red", ["ben", "cai"], True, 2)]
    world.end(cid)
    assert standing(board(a, cid)) == {"Red": (1, 63.4921)}
    assert world.sql("select * from ratings") == []                     # teams have none
    told = {r["user_id"]: r["text"] for r in world.sql("select user_id, text from notifications")}
    assert told == dict.fromkeys((b.id, c.id), "The results of Mock are out.")


def test_a_user_id_equal_to_a_team_id_gives_no_access(teams):
    world, cid, people, red, _ = teams
    owner = next(p for p in people if p.id in (red, red + 1) and p.name in ("ana", "solo") or p.id == red)
    sid = people[1].submit("tab", cid)
    outsider = people[3]
    world.sql("update contest_team_members set team_id = team_id where user_id = %s", owner.id)
    r = outsider.put(f"/contests/{cid}/selections", {"task_id": "tab", "submission_ids": [sid]})
    assert r.status_code == 403
    assert world.sql("select count(*) as n from selections")[0]["n"] == 0


def test_disqualifying_a_team(teams):
    world, cid, (a, b, c, _), red, blue = teams
    coach = world.user("coach", "coach")
    b.submit("tab", cid, b"1")
    assert coach.put(f"/admin/contests/{cid}/disqualified/{red}", {"reason": "x"}).status_code == 200
    assert c.create("tab", cid, b"2").status_code == 403
    assert a.create("tab", cid, b"2").status_code == 200


# ── the judge is slow, down or out of money ───────────────────────────────────

def test_budget_guard_queues_and_the_ticker_resumes(mock, monkeypatch):
    import dispatch
    import quotas
    import ticker
    world, cid, ana, _, coach = mock
    monkeypatch.setattr(quotas, "BUDGET_GUARD_USD", 0)
    sid = ana.submit("tab", cid)
    assert ana.get(f"/submissions/{sid}").json()["status"] == "queued"
    ticker.tick()
    assert world.modal.named("grade") == []
    monkeypatch.setattr(quotas, "BUDGET_GUARD_USD", 29)
    ticker.tick()
    assert ana.get(f"/submissions/{sid}").json()["status"] == "running"
    with world.connect() as conn:
        at_most = dispatch.month_spend(conn)
        assert at_most == pytest.approx((900 + 60) / 3600 * 0.45)    # the whole time limit, until it is done
    world.finish(sid)                                                # took 60 s
    ana.get(f"/submissions/{sid}")
    with world.connect() as conn:
        assert dispatch.month_spend(conn) == pytest.approx(120 / 3600 * 0.45)


def test_modal_spend_limit_puts_it_back_in_the_queue(mock):
    world, cid, ana, *_ = mock
    sid = ana.submit("tab", cid)
    call = world.sql("select modal_call_id as c from submissions")[0]["c"]
    world.modal.results[call] = {"verdict": "Crash", "error": "spend_limit"}
    assert ana.get(f"/submissions/{sid}").json()["status"] == "queued"


def test_two_tickers_start_a_queued_submission_once(mock):
    import ticker
    world, cid, ana, *_ = mock
    world.modal.down = True
    ana.submit("tab", cid)
    world.modal.down = False
    world.sql("update submissions set retry_at = now() - interval '1 second'")
    threads = [threading.Thread(target=ticker.tick) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(world.modal.named("grade")) == 1


def test_a_lost_judge_call_is_a_crash_and_does_not_count(mock):
    import dispatch
    world, cid, ana, *_ = mock
    sid = ana.submit("tab", cid)
    call = world.sql("select modal_call_id as c from submissions")[0]["c"]
    world.modal.results[call] = dispatch.JudgeFailed("OutputExpiredError")
    r = ana.get(f"/submissions/{sid}").json()
    assert (r["status"], r["verdict"], r["counted"]) == ("done", "Crash", False)


def test_the_ticker_runs_a_contest_and_then_rests(world):
    import ticker
    assert ticker.tick() == ticker.IDLE_S                             # nothing to do: let the database sleep
    cid = world.contest(world.task("tab", opened=False), start="10 minutes")
    assert 590 < ticker.tick() < 601
    assert world.modal.calls == []                                    # the kit stays private until the start
    world.sql("update contests set start_at = now() - interval '1 second' where id = %s", cid)
    assert ticker.tick() == ticker.IDLE_S
    assert [c.args for c in world.modal.named("release_kit")] == [("tab",)]
    world.end(cid)
    ticker.tick()
    done = world.sql("select finalized_at is not null as f from contests")[0]["f"]
    assert done and world.sql("select open_at is not null as o from tasks")[0]["o"]
