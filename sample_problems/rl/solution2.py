"""Solution 2 (belief-space search, no learning).

Belief: the goal is equally likely to be in any cell not seen yet; every seen
cell is ruled out. Standing on a cell v reveals R(v), the unseen cells in the
view window around v, so going there finds the goal with probability
|R(v)| / (number of unseen cells).

Each turn the agent:
  1. walks straight to the goal once it is seen and a known path leads there;
  2. otherwise picks the reachable viewpoint v with the lowest expected
     turns per unit of probability found, walk(v) / P(goal in R(v)), looking
     one viewpoint ahead: v is also scored as the start of a tour (v, w);
  3. keeps that target until it is reached or reveals nothing more, so it
     does not flip back and forth between two similar choices.
"""

from collections import deque

MOVES = {"U": (-1, 0), "D": (1, 0), "L": (0, -1), "R": (0, 1)}
CANDIDATES = 8  # viewpoints considered for the look-ahead


class Agent:
    def __init__(self):
        self.known = {}  # (row, col) -> "empty" | "wall" | "goal"
        self.goal = None
        self.target = None
        self.k = 1

    def act(self, observation: dict) -> str:
        r0, c0 = pos = tuple(observation["position"])
        self.k = k = observation["fov_radius"]
        for dr, row in enumerate(observation["fov"]):
            for dc, cell in enumerate(row):
                p = (r0 + dr - k, c0 + dc - k)
                self.known[p] = cell
                if cell == "goal":
                    self.goal = p

        dist, parent = self._bfs(pos)
        if self.goal in parent:  # goal seen and a known path leads to it
            target = self.goal
        else:
            if self.target is None or self.target == pos or not self._reveal(self.target):
                self.target = self._pick_viewpoint(pos, dist)
            target = self.target
        if target is None or target not in parent:
            return "U"  # nothing reachable left to explore (invalid map)

        while parent[target] != pos:
            target = parent[target]
        return next(m for m, (dr, dc) in MOVES.items() if (r0 + dr, c0 + dc) == target)

    # --- belief ------------------------------------------------------------
    def _reveal(self, v):
        """Unseen cells that come into view when standing on v."""
        k = self.k
        return {(v[0] + i, v[1] + j) for i in range(-k, k + 1) for j in range(-k, k + 1)
                if (v[0] + i, v[1] + j) not in self.known}

    def _bfs(self, start):
        """Walking distances over known open cells."""
        dist, parent = {start: 0}, {start: None}
        queue = deque([start])
        while queue:
            r, c = cur = queue.popleft()
            for dr, dc in MOVES.values():
                n = (r + dr, c + dc)
                if n not in dist and self.known.get(n, "wall") != "wall":
                    dist[n], parent[n] = dist[cur] + 1, cur
                    queue.append(n)
        return dist, parent

    def _pick_viewpoint(self, pos, dist):
        reveals = {v: self._reveal(v) for v in dist if v != pos}
        reveals = {v: r for v, r in reveals.items() if r}
        if not reveals:
            return None
        unseen = len(set().union(*reveals.values()))

        # Greedy ratio first, then a one-step look-ahead over the best few:
        # tour (v, w) costs E = walk(v) + P(miss at v) * walk(v -> w) expected
        # turns and finds the goal with probability p(v) + p(w | v unseen);
        # pick the v of the tour with the lowest E / probability.
        ranked = sorted(reveals, key=lambda v: dist[v] / len(reveals[v]))[:CANDIDATES]
        best, best_cost = ranked[0], float("inf")
        for v in ranked:
            p_v = len(reveals[v]) / unseen
            cost = dist[v] / p_v
            from_v, _ = self._bfs(v)
            for w in ranked:
                p_w = len(reveals[w] - reveals[v]) / unseen
                if w != v and w in from_v and p_w:
                    cost = min(cost, (dist[v] + (1 - p_v) * from_v[w]) / (p_v + p_w))
            if cost < best_cost:
                best, best_cost = v, cost
        return best
