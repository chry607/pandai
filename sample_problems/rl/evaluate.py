"""Interactive evaluator for the hidden-goal grid search problem.

For each map in a split folder, a fresh Agent is created and the evaluator runs:

    observation -> agent.act(observation) -> move -> next observation -> ...

until the agent stands on the goal or runs out of turns.

Score per map:   optimal_turns / turns_used   (0 if the goal is not reached)
Final score:     mean over all maps, in [0, 1].

Splits:
    test_data/public/  given to students; local runs report the VALIDATION score
    test_data/hidden/  never shipped; used only to grade submissions (TEST score)

Usage:
    python evaluate.py                                # solution.py on test_data/public
    python evaluate.py solution1.py                   # another solution file
    python evaluate.py solution.py test_data/hidden   # grader: the hidden split
"""

import importlib.util
import json
import sys
from collections import deque
from pathlib import Path

HERE = Path(__file__).resolve().parent
MOVES = {"U": (-1, 0), "D": (1, 0), "L": (0, -1), "R": (0, 1)}
CELL_NAMES = {"#": "wall", ".": "empty", "S": "empty", "G": "goal"}


class GridMap:
    """A map loaded from JSON: '#' wall, '.' empty, 'S' start, 'G' goal."""

    def __init__(self, data: dict):
        rows = data["grid"]
        if not rows or any(len(r) != len(rows[0]) for r in rows):
            raise ValueError("grid must be a non-empty list of equal-length strings")
        bad = {ch for r in rows for ch in r} - CELL_NAMES.keys()
        if bad:
            raise ValueError(f"unknown grid characters: {sorted(bad)}")
        self.rows = rows
        self.height, self.width = len(rows), len(rows[0])
        self.start = self._find_one("S")
        self.goal = self._find_one("G")
        self.fov_radius = int(data.get("fov_radius", 2))
        if self.fov_radius < 1:
            raise ValueError("fov_radius must be at least 1")
        self.optimal = self._shortest_path()
        if self.optimal is None:
            raise ValueError("goal is unreachable from start")
        self.max_turns = int(data.get("max_turns", 4 * self.height * self.width))
        if self.max_turns < self.optimal:
            raise ValueError("max_turns is smaller than the optimal path")

    def _find_one(self, ch):
        hits = [(r, c) for r, row in enumerate(self.rows) for c, v in enumerate(row) if v == ch]
        if len(hits) != 1:
            raise ValueError(f"grid must contain exactly one '{ch}', found {len(hits)}")
        return hits[0]

    def is_wall(self, r, c):
        """Out-of-bounds cells count as walls."""
        return not (0 <= r < self.height and 0 <= c < self.width) or self.rows[r][c] == "#"

    def cell(self, r, c):
        return "wall" if self.is_wall(r, c) else CELL_NAMES[self.rows[r][c]]

    def fov(self, r, c):
        """Square window of side 2*fov_radius+1 centred on (r, c)."""
        k = self.fov_radius
        return [[self.cell(r + dr, c + dc) for dc in range(-k, k + 1)] for dr in range(-k, k + 1)]

    def _shortest_path(self):
        dist = {self.start: 0}
        queue = deque([self.start])
        while queue:
            r, c = queue.popleft()
            if (r, c) == self.goal:
                return dist[(r, c)]
            for dr, dc in MOVES.values():
                nxt = (r + dr, c + dc)
                if nxt not in dist and not self.is_wall(*nxt):
                    dist[nxt] = dist[(r, c)] + 1
                    queue.append(nxt)
        return None


def observe(grid, pos, turn):
    return {
        "position": pos,                 # (row, col), absolute
        "fov": grid.fov(*pos),           # fov[fov_radius][fov_radius] is the agent's cell
        "fov_radius": grid.fov_radius,
        "turn": turn,                    # moves made so far
    }


def run_episode(agent_cls, grid):
    """Play one map. Returns (turns_used, reached_goal)."""
    agent = agent_cls()
    pos = grid.start
    for turn in range(grid.max_turns):
        if pos == grid.goal:
            return turn, True
        move = agent.act(observe(grid, pos, turn))
        if move not in MOVES:
            raise ValueError(f"act() returned {move!r}; expected one of {sorted(MOVES)}")
        dr, dc = MOVES[move]
        nxt = (pos[0] + dr, pos[1] + dc)
        if not grid.is_wall(*nxt):   # bumping into a wall wastes the turn
            pos = nxt
    return grid.max_turns, pos == grid.goal


def load_agent(solution_path):
    spec = importlib.util.spec_from_file_location("solution", solution_path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    if not hasattr(module, "Agent"):
        raise AttributeError(f"{solution_path} must define class Agent")
    return module.Agent


def evaluate(solution_path, data_dir):
    agent_cls = load_agent(solution_path)
    files = sorted(Path(data_dir).glob("*.json"))
    if not files:
        raise FileNotFoundError(f"no .json maps in {data_dir}")

    scores = []
    for path in files:
        grid = GridMap(json.loads(path.read_text()))
        try:
            turns, reached = run_episode(agent_cls, grid)
            score = grid.optimal / turns if reached and turns else float(reached)
            note = f"turns={turns} optimal={grid.optimal}" + ("" if reached else " (goal not reached)")
        except Exception as exc:  # a crash scores 0 on this map only
            score, note = 0.0, f"error: {type(exc).__name__}: {exc}"
        scores.append(score)
        print(f"{path.name:<20} score={score:.4f}  {note}")

    final = sum(scores) / len(scores)
    label = "TEST" if Path(data_dir).name == "hidden" else "VALIDATION"
    print(f"\n{label} SCORE: {final:.4f}  ({len(scores)} maps)")
    return final


if __name__ == "__main__":
    solution = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "solution.py"
    data = Path(sys.argv[2]) if len(sys.argv) > 2 else HERE / "test_data" / "public"
    evaluate(solution, data)
