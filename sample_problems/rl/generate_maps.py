"""Regenerate test_data/public (given to students) and test_data/hidden (submission
grading only). Fixed seeds, so the output is the same every run.

Usage: python generate_maps.py
"""
import json, random
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "test_data"

def maze(h, w, rng, extra_open=0.0):
    g = [["#"] * w for _ in range(h)]
    stack = [(1, 1)]; g[1][1] = "."
    while stack:
        r, c = stack[-1]
        nbrs = [(r+dr, c+dc, dr, dc) for dr, dc in ((2,0),(-2,0),(0,2),(0,-2))
                if 0 < r+dr < h-1 and 0 < c+dc < w-1 and g[r+dr][c+dc] == "#"]
        if not nbrs: stack.pop(); continue
        nr, nc, dr, dc = rng.choice(nbrs)
        g[r+dr//2][c+dc//2] = "."; g[nr][nc] = "."; stack.append((nr, nc))
    for r in range(1, h-1):
        for c in range(1, w-1):
            if g[r][c] == "#" and rng.random() < extra_open: g[r][c] = "."
    return g

def rooms(h, w, rng, density):
    g = [["#" if r in (0, h-1) or c in (0, w-1) or rng.random() < density else "."
          for c in range(w)] for r in range(h)]
    return g

def place(g, rng):
    cells = [(r, c) for r, row in enumerate(g) for c, v in enumerate(row) if v == "."]
    s = rng.choice(cells)
    far = sorted(cells, key=lambda p: -(abs(p[0]-s[0]) + abs(p[1]-s[1])))[: max(1, len(cells)//5)]
    gl = rng.choice(far)
    g[s[0]][s[1]] = "S"; g[gl[0]][gl[1]] = "G"
    return ["".join(row) for row in g]

# --- edge cases: each returns a grid with S and G already placed -----------

def blank(h, w):
    return [["#" if r in (0, h - 1) or c in (0, w - 1) else "." for c in range(w)] for r in range(h)]


def finish(g, s, gl):
    g[s[0]][s[1]] = "S"; g[gl[0]][gl[1]] = "G"
    return g


def goal_adjacent(rng):
    """Optimal is 1 turn: any wasted move halves the score."""
    g = blank(rng.randint(8, 14), rng.randint(8, 14))
    s = (rng.randint(2, len(g) - 3), rng.randint(2, len(g[0]) - 3))
    dr, dc = rng.choice([(0, 1), (0, -1), (1, 0), (-1, 0)])
    return finish(g, s, (s[0] + dr, s[1] + dc)), 2


def wall_between(rng):
    """Goal is visible at the start but behind a wall: walking straight at it fails."""
    h, w = rng.randint(9, 14), rng.randint(11, 18)
    g, m = blank(h, w), w // 2
    for r in range(1, h - 2):
        g[r][m] = "#"
    return finish(g, (rng.randint(1, 2), m - 1), (rng.randint(1, 2), m + 1)), 2


def spiral(rng):
    """One long corridor: tests long episodes and turn limits."""
    n = rng.choice([15, 17, 19, 21])
    g = [["#"] * n for _ in range(n)]
    r, c, d = 1, 1, 0
    dirs = [(0, 1), (1, 0), (0, -1), (-1, 0)]
    g[r][c] = "."
    turns = 0
    while turns < 2:
        dr, dc = dirs[d]
        nr, nc = r + 2 * dr, c + 2 * dc
        if 0 < nr < n - 1 and 0 < nc < n - 1 and g[nr][nc] == "#" and g[nr + dr][nc + dc] != ".":
            g[r + dr][c + dc] = g[nr][nc] = "."
            r, c, turns = nr, nc, 0
        else:
            d, turns = (d + 1) % 4, turns + 1
    ends = [(1, 1), (r, c)]
    rng.shuffle(ends)
    return finish(g, *ends), 1


def comb(rng):
    """Corridor with many dead-end branches; goal at the tip of one branch."""
    L, w = rng.randint(3, 6), rng.choice([25, 29, 33])
    h, mid = 2 * L + 3, L + 1
    g = [["#"] * w for _ in range(h)]
    for c in range(1, w - 1):
        g[mid][c] = "."
    for c in range(2, w - 1, 2):
        for r in range(1, h - 1):
            g[r][c] = "."
    tip = (rng.choice([1, h - 2]), rng.choice(range(2, w - 1, 2)))
    return finish(g, (mid, 1), tip), 1


def hidden_pocket(rng):
    """Big open room, but the goal sits in a walled pocket close to the start."""
    h, w = rng.randint(18, 24), rng.randint(26, 34)
    g = blank(h, w)
    s = (rng.randint(3, h - 4), 2)
    gl = (s[0] + rng.choice([-1, 1]), 6)
    for dr in (-1, 0, 1):
        for dc in (-1, 0, 1):
            g[gl[0] + dr][gl[1] + dc] = "#"
    g[gl[0]][gl[1] + 1] = "."   # the only opening faces away from the start
    return finish(g, s, gl), 1


def decoy_room(rng):
    """Start at the door between a big empty room and a maze; goal is in the maze."""
    h = rng.choice([15, 17, 19])
    room_w, mz = rng.randint(10, 16), maze(h, rng.choice([21, 25]), rng)
    g = [["#" if r in (0, h - 1) or c == 0 else "." for c in range(room_w)] + ["#"] + mz[r][1:]
         for r in range(h)]
    door = (rng.randrange(1, h - 1, 2), room_w)
    g[door[0]][door[1]] = "."
    cells = [(r, c) for r in range(h) for c in range(room_w + 1, len(g[0])) if g[r][c] == "."]
    gl = max(cells, key=lambda p: abs(p[0] - door[0]) + abs(p[1] - door[1]) + rng.random())
    return finish(g, door, gl), 2


def corridor_line(rng):
    """1-wide line, goal at one end: picking the wrong direction costs a lot."""
    w = rng.randint(30, 60)
    g = blank(3, w)
    s = (1, rng.randint(w // 3, 2 * w // 3))
    return finish(g, s, (1, rng.choice([1, w - 2]))), 1


def pillars(rng):
    """Grid of single-cell pillars with a 1-cell view."""
    h, w = rng.randint(15, 25), rng.randint(15, 25)
    g = [["#" if r in (0, h - 1) or c in (0, w - 1) or (r % 2 == 0 and c % 2 == 0) else "."
          for c in range(w)] for r in range(h)]
    return [list(row) for row in place(g, rng)], 1


def big_maze(rng):
    """Large maze with a 1-cell view: speed and memory of the agent."""
    return [list(row) for row in place(maze(61, 81, rng), rng)], 1


def corner_to_corner(rng):
    """Empty room, opposite corners, 1-cell view."""
    h, w = rng.randint(20, 30), rng.randint(20, 30)
    return finish(blank(h, w), (1, 1), (h - 2, w - 2)), 1


def enclosed_start(rng):
    """Start inside a small walled room whose door faces away from the goal."""
    h, w = rng.randint(16, 22), rng.randint(24, 32)
    g = blank(h, w)
    r1, c1 = h // 2 - 3, 4
    for r in range(r1, r1 + 7):
        for c in range(c1, c1 + 7):
            if r in (r1, r1 + 6) or c in (c1, c1 + 6):
                g[r][c] = "#"
    g[r1 + 3][c1] = "."   # door on the left; the goal is on the right
    gl = (rng.randint(1, h - 2), rng.randint(w - 6, w - 2))
    return finish(g, (r1 + 3, c1 + 3), gl), 2


def transform(rows, rng):
    """Random rotation / mirror so the goal is never always in the same direction."""
    for _ in range(rng.randrange(4)):
        rows = ["".join(col) for col in zip(*rows[::-1])]
    if rng.random() < 0.5:
        rows = [row[::-1] for row in rows]
    return rows


KINDS = {
    "open_small":   lambda rng: (place(rooms(10, 10, rng, 0.0), rng), 2),
    "sparse_walls": lambda rng: (place(rooms(15, 20, rng, 0.15), rng), 2),
    "maze_small":   lambda rng: (place(maze(15, 15, rng), rng), 2),
    "maze_loops":   lambda rng: (place(maze(21, 31, rng, 0.08), rng), 2),
    "maze_narrow":  lambda rng: (place(maze(25, 25, rng), rng), 1),
    "open_large":   lambda rng: (place(rooms(30, 40, rng, 0.2), rng), 3),
}
EDGE_KINDS = {f.__name__: f for f in (
    goal_adjacent, wall_between, spiral, comb, hidden_pocket, decoy_room,
    corridor_line, pillars, big_maze, corner_to_corner, enclosed_start)}


def edge(build):
    def make(rng):
        g, k = build(rng)
        return transform(["".join(row) for row in g], rng), k
    return make


KINDS.update({f"edge_{name}": edge(build) for name, build in EDGE_KINDS.items()})


def make_split(name, seed, per_kind):
    """Same map kinds in every split; different random maps."""
    rng = random.Random(seed)
    out = ROOT / name
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.json"):
        old.unlink()
    for kind, build in KINDS.items():
        for i in range(per_kind):
            grid, k = build(rng)
            (out / f"{kind}_{i + 1}.json").write_text(
                json.dumps({"fov_radius": k, "grid": grid}, indent=1) + "\n")


make_split("public", seed=2026, per_kind=1)
make_split("hidden", seed=91731, per_kind=3)
