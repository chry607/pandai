"""Ratings, with Codeforces' formula (codeforces.com/blog/entry/20762). Pure: no database.

Everybody starts at 1500. From the ratings follows which place each person could expect; doing better
than that raises their rating, doing worse lowers it. In a group as small as ours the changes are
shifted so that they add up to zero: the average stays 1500.
"""
from math import sqrt

START = 1500


def beats(a: float, b: float) -> float:
    """How likely somebody rated a is to finish before somebody rated b."""
    return 1 / (1 + 10 ** ((b - a) / 400))


def after(before: dict[int, int], places: dict[int, float]) -> dict[int, int]:
    """New ratings from the old ones and the places of one contest (1 is the best; tied people share
    the middle of their places)."""
    if len(places) < 2:
        return {who: before[who] for who in places}

    def expected_place(rating: float, who: int) -> float:
        return 1 + sum(beats(before[other], rating) for other in places if other != who)

    change = {}
    for who, place in places.items():
        # Between the expected and the real place; then half way to the rating that would expect it.
        target = sqrt(place * expected_place(before[who], who))
        low, high = 0.0, 4000.0
        while high - low > 0.01:
            middle = (low + high) / 2
            if expected_place(middle, who) > target:
                low = middle
            else:
                high = middle
        change[who] = (low - before[who]) / 2
    mean = sum(change.values()) / len(change)
    return {who: round(before[who] + c - mean) for who, c in change.items()}
