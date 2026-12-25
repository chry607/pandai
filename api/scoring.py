"""Contest scoring (PLAN.md §9). Pure functions: no database, no clock, no rounding.

A problem's points for one raw score:
    Reference = Min + 0.9 (SC - Min), where Min is the baseline's score and SC the reference's;
    Top = the better of Reference and the best submission (Max_Submission);
    points = 100 (raw - Min) / (Top - Min), clamped to 0..100. A failed submission scores 0.
The same formula serves "higher is better" and "lower is better": both differences change sign.
"""
from bisect import bisect_left
from dataclasses import dataclass, field
from datetime import datetime
from math import fsum


def better(a: float, b: float, direction: str) -> bool:
    return a > b if direction == "higher" else a < b


def points(raw: float | None, mn: float, sc: float, best: float | None, direction: str) -> float:
    if raw is None:
        return 0.0
    reference = mn + 0.9 * (sc - mn)
    top = best if best is not None and better(best, reference, direction) else reference
    if top == mn:
        return 0.0
    return min(100.0, max(0.0, 100.0 * (raw - mn) / (top - mn)))


@dataclass
class Sub:
    """One graded submission, as scoring sees it. A split that did not score has no raw value."""
    id: str
    who: int                       # the participant: a user, or a team in a team contest
    received_at: datetime
    validation: float | None = None
    test: float | None = None


def auto_select_finals(subs: list[Sub], picked: list[str], direction: str, n: int = 2) -> list[str]:
    """The participant's own picks first; the rest filled with their best valid validation scores.
    Ties go to the later submission; a submission is never picked twice."""
    chosen = [p for p in dict.fromkeys(picked) if any(s.id == p for s in subs)][:n]
    rest = [s for s in subs if s.id not in chosen and s.validation is not None]
    sign = 1 if direction == "higher" else -1
    rest.sort(key=lambda s: (sign * s.validation, s.received_at), reverse=True)
    return chosen + [s.id for s in rest[: n - len(chosen)]]


@dataclass
class Cell:
    """One participant's result on one problem."""
    points: float = 0.0
    raw: float | None = None
    minutes: float | None = None   # from the contest start to the scoring submission
    submission_id: str | None = None
    tries: int = 0
    at: datetime | None = None     # when the scoring submission came in
    rank: int | None = None        # on this problem alone; None if nothing scored


@dataclass
class Row:
    who: int
    cells: dict = field(default_factory=dict)   # {task key: Cell}
    official: bool = True                        # False: out of competition
    total: float = 0.0
    minutes: float = 0.0                         # sum over problems that beat the baseline
    rank: int = 0


def score_task(subs: list[Sub], split: str, mn: float, sc: float, direction: str,
               start: datetime, guests=frozenset()) -> dict[int, Cell]:
    """Each participant's best points on one problem over the given submissions. The guests are out of
    competition: each is scored as if no other guest were there, and never changes anyone's points or rank."""
    official = [s for s in subs if s.who not in guests]
    rules = (split, mn, sc, direction, start)
    cells = _cells(official, *rules)
    for g in {s.who for s in subs} & set(guests):
        cells[g] = _cells(official + [s for s in subs if s.who == g], *rules)[g]
    _rank_cells(cells, direction, guests)
    return cells


def _rank_cells(cells: dict[int, Cell], direction: str, guests):
    """The problem's own leaderboard: the best raw score first, then the earlier submission."""
    sign = -1 if direction == "higher" else 1
    keys = {who: (sign * c.raw, c.at) for who, c in cells.items() if c.raw is not None}
    official = sorted(k for who, k in keys.items() if who not in guests)
    for who, key in keys.items():
        cells[who].rank = 1 + bisect_left(official, key)


def _cells(subs: list[Sub], split: str, mn: float, sc: float, direction: str, start: datetime) -> dict[int, Cell]:
    """The best raw score counts, and between equal ones the earlier submission. Its time counts only
    if it beats the baseline."""
    best = None
    for s in subs:
        r = getattr(s, split)
        if r is not None and (best is None or better(r, best, direction)):
            best = r
    cells: dict[int, Cell] = {}
    for s in sorted(subs, key=lambda s: s.received_at):
        cell = cells.setdefault(s.who, Cell())
        cell.tries += 1
        raw = getattr(s, split)
        if raw is not None and (cell.raw is None or better(raw, cell.raw, direction)):
            p = points(raw, mn, sc, best, direction)
            cell.points, cell.raw, cell.submission_id, cell.at = p, raw, s.id, s.received_at
            cell.minutes = (s.received_at - start).total_seconds() / 60 if p > 0 else None
    return cells


def rank(rows: list[Row]) -> list[Row]:
    """Total points, highest first; then less time. Rows still equal share a rank (1, 1, 3). A row out
    of competition gets the rank it would have had, and takes nobody's.
    Full precision: fsum is exact whatever the order, so equal results give equal totals."""
    for r in rows:
        r.total = fsum(c.points for c in r.cells.values())
        r.minutes = fsum(c.minutes for c in r.cells.values() if c.minutes is not None)
    rows.sort(key=lambda r: (-r.total, r.minutes, not r.official))
    official = [(-r.total, r.minutes) for r in rows if r.official]
    for r in rows:
        r.rank = 1 + bisect_left(official, (-r.total, r.minutes))
    return rows
