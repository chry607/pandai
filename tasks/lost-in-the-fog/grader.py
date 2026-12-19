"""Judge for Lost in the Fog (interactive). Public: it ships in the kit.

The rules of the game live here, so check.py, grader.local and Modal play it identically.
Inputs per split: one <map>.json per map. Labels per split: optimal.json {map: shortest path}.
"""
import json
from collections import deque
from pathlib import Path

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


def play(agent_cls, grid):
    """One map with a fresh Agent. Returns (turns_used, reached_goal)."""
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


# --- the four functions the platform calls -------------------------------------------

def load_inputs(inputs_dirs, public_dir):
    return {split: {p.stem: GridMap(json.loads(p.read_text())) for p in sorted(Path(d).glob("*.json"))}
            for split, d in inputs_dirs.items()}


def run(solution, inputs):
    """Every map of every split. A crash or invalid move scores 0 on that map only."""
    agent_cls = solution.Agent  # no Agent class → PE
    outputs = {}
    for split, maps in inputs.items():
        outputs[split] = {}
        for name, grid in maps.items():
            try:
                turns, reached = play(agent_cls, grid)
                outputs[split][name] = {"turns": turns, "reached": reached}
            except Exception as exc:  # noqa: BLE001 - per-map error, as the statement says
                outputs[split][name] = {"turns": 0, "reached": False, "error": f"{type(exc).__name__}: {exc}"}
    return outputs


def validate(outputs):
    if not isinstance(outputs, dict) or not outputs:
        raise ValueError("expected one result per map")
    for name, r in outputs.items():
        if not (isinstance(r, dict) and isinstance(r.get("turns"), int) and r["turns"] >= 0
                and isinstance(r.get("reached"), bool)):
            raise ValueError(f"{name}: malformed result {r!r}")


def score(outputs, labels_dir):
    """Mean over maps of optimal / turns (0 where the goal was not reached)."""
    optimal = json.loads((Path(labels_dir) / "optimal.json").read_text())
    if set(outputs) != set(optimal):
        raise ValueError("results do not cover exactly the split's maps")
    per_map = [optimal[m] / r["turns"] if r["reached"] and r["turns"] else float(r["reached"])
               for m, r in outputs.items()]
    return sum(per_map) / len(per_map)
