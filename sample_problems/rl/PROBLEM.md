# Lost in the Fog

> **Task type:** interactive / reinforcement learning · **Entry file:** `solution.py` · **Metric:** path efficiency (higher is better, max 1.0)

## Story

The rescue drone **PANDA-7** has landed in an abandoned underground facility.
Somewhere in the tunnels is a distress beacon, and PANDA-7 has to reach it.

The facility is dark and full of dust. PANDA-7's lamp lights only a small
square around it, and its map of the facility was lost in the crash. It does
know its own coordinates exactly.

Battery is short, so every step counts. Mission control does not judge you on
whether you reach the beacon. It judges you on **how close your route was to
the shortest possible route**, one you could only plan if you could see the
whole facility.

Write the brain of PANDA-7.

---

## Task

You control an agent on a hidden 2-D grid. Each cell is one of:

| Cell    | Meaning                                             |
| ------- | --------------------------------------------------- |
| `empty` | Floor. You can walk here.                           |
| `wall`  | Blocked. Everything outside the map is also a wall. |
| `goal`  | The beacon. Exactly one per map.                    |

Each turn you receive:

- your position,
- your **field of view (FOV)**: the cells in a square around you.

You answer with one move. The judge applies it and sends the next observation.
This repeats until you stand on the goal or run out of turns.

This is an **interactive problem**, like interactive tasks in ICPC: the judge
and your program take turns, and you never see the full map.

---

## Interaction protocol

Implement a class `Agent` in `solution.py`:

```python
class Agent:
    def __init__(self):
        # Called once at the start of every map. Reset your memory here.
        ...

    def act(self, observation: dict) -> str:
        # Called once per turn. Return "U", "D", "L" or "R".
        ...
```

### The observation

```python
{
    "position":   (row, col),   # your absolute position on the map
    "fov":        [[str, ...]], # (2k+1) x (2k+1) cells centred on you
    "fov_radius": k,            # fov[k][k] is the cell you stand on
    "turn":       int,          # moves made so far on this map (starts at 0)
}
```

- `fov[i][j]` is the cell at `(row + i - k, col + j - k)`. Each value is
  `"empty"`, `"wall"` or `"goal"`.
- The FOV is a plain square: walls do **not** block your view. You can see a
  goal behind a wall, but you still have to walk around it.
- Cells outside the map appear as `"wall"`. You are **not** told the size of
  the map.
- Coordinates: `(0, 0)` is the top-left corner, rows grow downward and
  columns grow to the right.

### Moves

| Move  | Effect  |
| ----- | ------- |
| `"U"` | row − 1 |
| `"D"` | row + 1 |
| `"L"` | col − 1 |
| `"R"` | col + 1 |

Rules:

- Every call to `act()` costs **one turn**, even if the move hits a wall.
- Moving into a wall leaves you where you are (the turn is still spent).
- The map ends **as soon as you step onto the goal**. `act()` is not called again.
- Returning anything other than `"U"`, `"D"`, `"L"` or `"R"` is an error.

### Example

Hidden map, with `fov_radius = 1` (`S` = start, `G` = goal):

```
#######
#S..#.#
#.#...#
#...#G#
#######
```

First observation:

```python
{
    "position": (1, 1),
    "fov": [["wall", "wall",  "wall"],
            ["wall", "empty", "empty"],
            ["wall", "empty", "wall"]],
    "fov_radius": 1,
    "turn": 0,
}
```

The shortest path is 6 moves (`R R D R R D`). An agent that first explores
down the left side and reaches the goal in 9 moves scores `6 / 9 = 0.6667`
on this map.

---

## Evaluation metric

For each map _m_:

$$
\text{score}_m =
\begin{cases}
\dfrac{\text{optimal}_m}{\text{turns}_m} & \text{if the goal is reached within } \text{max\_turns}_m \\[6pt]
0 & \text{otherwise}
\end{cases}
$$

- **optimal_m**: the length of the shortest path from start to goal on the
  full map, computed with BFS by the judge.
- **turns_m**: the number of times your `act()` was called on that map.

The final score is the **mean over all maps**:

$$
\text{Score} = \frac{1}{M} \sum_{m=1}^{M} \text{score}_m \quad \in [0, 1]
$$

A score of 1.0 on a map means you walked the shortest path, as if you had
known the map in advance. Because the map is hidden, an average of 1.0 is not
reachable. The challenge is to explore efficiently.

### Errors

Errors are counted **per map**:

| Situation                                              | Score on that map |
| ------------------------------------------------------ | ----------------- |
| Goal reached                                           | `optimal / turns` |
| Turn limit reached without finding the goal            | 0                 |
| `act()` raises an exception or returns an invalid move | 0                 |

Every map still runs, so a crash on one map does not affect the others.

These errors make the **whole submission** fail:

- `solution.py` cannot be imported,
- it has no class `Agent`,
- it exceeds the time or memory limit.

---

## Constraints

|                    | Limit                                                                                     |
| ------------------ | ----------------------------------------------------------------------------------------- |
| Map height × width | 3 ≤ H, W ≤ 100                                                                            |
| FOV radius `k`     | 1 ≤ k ≤ 3 (fixed for a map, given in every observation)                                   |
| Turn limit per map | `max_turns = 4 × H × W`                                                                   |
| Start / goal       | Exactly one each, different cells, the goal is always reachable                           |
| Time limit         | 15 minutes for the whole run (all maps together)                                          |
| Memory             | 32 GB                                                                                     |
| Environment        | Python 3.13, contest package list, **no internet**                                        |
| Submission         | `solution.py` (plus optional small data files, such as learned weights), ≤ 10 MB in total |

A new `Agent` is created for every map, so nothing carries over from one map
to the next through the object. Do not rely on module-level globals either:
the maps may run in any order.

---

## Data

| Split                | Where                                             | Used for                                             |
| -------------------- | ------------------------------------------------- | ---------------------------------------------------- |
| **Public** (17 maps) | `test_data/public/`, included in your starter kit | Local testing. Gives your **validation score**.      |
| **Hidden** (51 maps) | Judge only                                        | Grading your submissions. Gives your **test score**. |

Both splits contain **the same kinds of map** but different maps. The kinds
include:

- open rooms, small and large,
- rooms with scattered walls or pillars,
- mazes: tree-like, with loops, and with 1-cell vision,
- corridors, spirals and dead-end "combs",
- tricky layouts, such as a goal you can see behind a wall, a goal hidden in
  a small pocket near the start, a start inside a closed room, and a decoy
  open room next to a maze.

Maps may be rotated or mirrored. Do not assume the goal is in any particular
direction.

### Map file format

```json
{
  "fov_radius": 2,
  "grid": ["#######", "#S..#.#", "#.#...#", "#...#G#", "#######"],
  "max_turns": 140
}
```

`#` is a wall, `.` is empty, `S` is the start and `G` is the goal. `max_turns`
is optional and defaults to `4 × H × W`. Your agent never sees this file; only
the judge does.

---

## Local testing

```bash
python evaluate.py                    # solution.py on the public maps
python evaluate.py my_agent.py        # any other file that defines Agent
```

Example output:

```
maze_small_1.json    score=1.0000  turns=26 optimal=26
open_large_1.json    score=0.1899  turns=158 optimal=30
...
VALIDATION SCORE: 0.5100  (17 maps)
```

The local evaluator uses **exactly the same rules and scoring** as the judge.
The only difference is which maps it runs on.

---
