"""Hand-calculated cases for PLAN.md §9. Run from the repo root: pytest api/tests"""
import random
from datetime import datetime, timedelta, timezone

import pytest

from scoring import Cell, Row, Sub, auto_select_finals, points, rank, score_task

T0 = datetime(2026, 12, 20, 9, 0, tzinfo=timezone.utc)
at = lambda m: T0 + timedelta(minutes=m)  # noqa: E731


def test_the_two_official_examples():
    # Accuracy: baseline 0.60, SC 0.95, best 0.90 → Reference 0.915, 0.85 scores 79.3651
    assert round(points(0.85, 0.60, 0.95, 0.90, "higher"), 4) == 79.3651
    # RMSE: baseline 5, SC 2, best 2.5 → Reference 2.3 (-2.3 as higher-is-better), 3 scores 74.0741
    assert round(points(3, 5, 2, 2.5, "lower"), 4) == 74.0741


def test_points_reference_is_100():
    # Min 0.5, SC 0.9 → Reference 0.86
    assert points(0.86, 0.5, 0.9, None, "higher") == pytest.approx(100)
    assert points(0.68, 0.5, 0.9, None, "higher") == pytest.approx(50)
    assert points(0.40, 0.5, 0.9, None, "higher") == 0       # below the baseline
    assert points(None, 0.5, 0.9, None, "higher") == 0       # failed


def test_points_best_submission_raises_the_top():
    # 0.95 beats the Reference, so it is the new 100 and 0.86 scores 0.36 / 0.45 = 80
    assert points(0.86, 0.5, 0.9, 0.95, "higher") == pytest.approx(80)
    assert points(0.95, 0.5, 0.9, 0.95, "higher") == pytest.approx(100)
    assert points(0.86, 0.5, 0.9, 0.70, "higher") == pytest.approx(100)  # worse best: Reference stays


def test_points_lower_is_better():
    # Min 10, SC 2 → Reference 2.8; 6.4 is half way
    assert points(6.4, 10, 2, None, "lower") == pytest.approx(50)
    assert points(1.0, 10, 2, None, "lower") == pytest.approx(100)  # clamped
    assert points(12, 10, 2, None, "lower") == 0


def test_auto_select_finals():
    subs = [Sub("a", 1, at(1), 0.6), Sub("b", 1, at(2), 0.8), Sub("c", 1, at(3), 0.8),
            Sub("d", 1, at(4)), Sub("e", 1, at(5), 0.7)]
    assert auto_select_finals(subs, [], "higher") == ["c", "b"]          # tie → later first
    assert auto_select_finals(subs, ["a"], "higher") == ["a", "c"]       # own pick kept
    assert auto_select_finals(subs, ["c"], "higher") == ["c", "b"]       # never the same one twice
    assert auto_select_finals(subs, ["e", "a", "b"], "higher") == ["e", "a"]
    assert auto_select_finals(subs, ["zz"], "higher") == ["c", "b"]      # unknown id ignored
    assert auto_select_finals(subs, [], "lower") == ["a", "e"]
    assert auto_select_finals(subs[:1], [], "higher") == ["a"]           # fewer than two exist


def test_three_participant_contest():
    """Two problems. P1: Min 0.5, SC 0.9 (higher). P2: Min 10, SC 2 (lower).
    P1 test: u1 0.86 at 30 min, u2 0.68 at 20 min, u3 fails → 100, 50, 0.
    P2 test: u1 6.4 at 50 min, u2 2.8 at 40 min, u3 2.8 at 45 min → 50, 100, 100.
    Totals: u1 150 (80 min), u2 150 (60 min), u3 100 (45 min) → u2, u1, u3."""
    p1 = [Sub("1a", 1, at(30), test=0.86), Sub("2a", 2, at(20), test=0.68), Sub("3a", 3, at(10))]
    p2 = [Sub("1b", 1, at(50), test=6.4), Sub("2b", 2, at(40), test=2.8), Sub("3b", 3, at(45), test=2.8)]
    c1 = score_task(p1, "test", 0.5, 0.9, "higher", T0)
    c2 = score_task(p2, "test", 10, 2, "lower", T0)
    rows = rank([Row(u, {"p1": c1[u], "p2": c2[u]}) for u in (1, 2, 3)])
    assert [(r.who, round(r.total, 6), round(r.minutes, 6), r.rank) for r in rows] == [
        (2, 150, 60, 1), (1, 150, 80, 2), (3, 100, 45, 3)]
    assert c1[3].minutes is None  # a failed problem adds no time


def test_earlier_of_two_equal_finals_gives_the_time():
    subs = [Sub("late", 1, at(90), test=0.8), Sub("early", 1, at(20), test=0.8)]
    cell = score_task(subs, "test", 0.5, 0.9, "higher", T0)[1]
    assert (cell.submission_id, cell.minutes, cell.tries) == ("early", 20, 2)


def test_below_the_baseline_adds_no_time():
    assert score_task([Sub("a", 1, at(20), test=0.5)], "test", 0.5, 0.9, "higher", T0)[1].minutes is None


def test_a_problem_is_ranked_by_raw_score_alone():
    # All of these are under the baseline of 2.0 (0 points), and still in order.
    subs = [Sub("a1", 1, at(5), 2.9), Sub("a2", 1, at(9), 2.454), Sub("b", 2, at(3), 2.454), Sub("c", 3, at(1)),
            Sub("d", 4, at(20), 2.1), Sub("g", 9, at(30), 2.2), Sub("e", 5, at(9), 2.454)]
    cells = score_task(subs, "validation", 2.0, 1.0, "lower", T0, guests={9})
    assert {who: (c.rank, c.raw) for who, c in cells.items()} == {
        4: (1, 2.1), 9: (2, 2.2), 2: (2, 2.454), 1: (3, 2.454), 5: (3, 2.454), 3: (None, None)}
    assert cells[1].submission_id == "a2" and cells[1].points == 0
    up = score_task(subs, "validation", 2.0, 3.0, "higher", T0)
    assert (up[1].rank, up[1].raw, up[4].rank) == (1, 2.9, 5)


def test_ranks_are_shared_and_ignore_the_order_of_addition():
    rows = [Row(i, {k: Cell(p, p, 1.0) for k, p in cells}) for i, cells in enumerate([
        [("a", 0.1), ("b", 0.2), ("c", 0.3)], [("a", 0.3), ("b", 0.2), ("c", 0.1)], [("a", 0.0)]])]
    random.Random(0).shuffle(rows)
    # 0.1 + 0.2 + 0.3 != 0.3 + 0.2 + 0.1 with plain float addition
    assert [r.rank for r in rank(rows)] == [1, 1, 3]
