"""The rating formula (ratings.py)."""
import pytest

from ratings import START, after, beats


def test_the_chances():
    assert beats(1500, 1500) == 0.5
    assert beats(1900, 1500) == pytest.approx(10 / 11)          # 400 points: ten to one
    assert beats(1400, 1700) + beats(1700, 1400) == pytest.approx(1)


def test_ten_newcomers():
    new = after(dict.fromkeys(range(10), START), {i: i + 1 for i in range(10)})
    values = [new[i] for i in range(10)]
    assert values == sorted(values, reverse=True)
    assert sum(values) == pytest.approx(10 * START, abs=5)      # nothing is won that nobody lost
    assert 80 < values[0] - START < 200


def test_only_a_surprise_moves_much():
    before = {1: 1800, 2: 1500, 3: 1300}
    expected = after(before, {1: 1, 2: 2, 3: 3})
    upset = after(before, {1: 3, 2: 2, 3: 1})
    moved = lambda new: max(abs(new[i] - before[i]) for i in before)  # noqa: E731
    assert moved(expected) < 75 and moved(upset) > 200


def test_a_tie_among_equals_changes_nothing():
    before = dict.fromkeys(range(4), START)
    assert after(before, dict.fromkeys(range(4), 2.5)) == before


def test_alone_there_is_nobody_to_compare_with():
    assert after({7: 1620}, {7: 1}) == {7: 1620}
