"""Solution 1 (BFS, no learning): remember every seen cell, walk to the goal once seen,
otherwise walk to the nearest cell next to unexplored space (frontier)."""

from collections import deque

MOVES = {"U": (-1, 0), "D": (1, 0), "L": (0, -1), "R": (0, 1)}


class Agent:
    def __init__(self):
        self.known = {}  # (row, col) -> "empty" | "wall" | "goal"

    def act(self, observation: dict) -> str:
        r0, c0 = observation["position"]
        k = observation["fov_radius"]
        for dr, row in enumerate(observation["fov"]):
            for dc, cell in enumerate(row):
                self.known[(r0 + dr - k, c0 + dc - k)] = cell

        # BFS over known open cells; stop at the goal, else at the nearest frontier.
        start = (r0, c0)
        parent = {start: None}
        queue = deque([start])
        target = None
        frontier = None
        while queue:
            cur = queue.popleft()
            if self.known.get(cur) == "goal":
                target = cur
                break
            for dr, dc in MOVES.values():
                nxt = (cur[0] + dr, cur[1] + dc)
                if nxt not in self.known:
                    frontier = frontier or cur
                elif nxt not in parent and self.known[nxt] != "wall":
                    parent[nxt] = cur
                    queue.append(nxt)
        target = target or frontier
        if target is None or target == start:
            return "U"  # nothing left to explore (should not happen on valid maps)

        while parent[target] != start:
            target = parent[target]
        return next(m for m, (dr, dc) in MOVES.items()
                    if (r0 + dr, c0 + dc) == target)
