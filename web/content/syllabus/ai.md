# Artificial Intelligence Foundations

Artificial intelligence before and beside learning: agents that search, plan, reason and choose. In a contest these problems hand you a simulator or instances to solve, and the score is how good your decisions are.

## Intelligent agents
An agent sees observations and picks actions. A **rational** one picks the action with the best expected outcome given what it has seen, not the one that turns out best.

- Describe the task first: what is observed, what can be done, what is rewarded, when it ends. Is the state fully visible? Do actions always do the same thing? Does anybody else act?
- **Reflex** agents map the observation to an action. **Model-based** ones keep a state, because the observation alone is not enough. **Goal-** and **utility-based** ones look ahead.
- The loop is always the same: observe, update the state, choose, act.
- **Environments** can be fully or partly observable, deterministic or random, with one agent or several, turn by turn or continuous. **Goals** say what counts as success, a utility how good each success is.
- This **perception-action loop** is the same for a chess program, a robot and a language model with tools.

```python
import gymnasium as gym

class Reflex:
    """Pushes the cart towards the side the pole falls to."""
    def act(self, observation):
        _, _, angle, speed = observation
        return int(angle + 0.5 * speed > 0)

env, agent = gym.make("CartPole-v1"), Reflex()
total = 0
for episode in range(5):
    observation, _ = env.reset(seed=episode)
    done = False
    while not done:
        observation, reward, terminated, truncated, _ = env.step(agent.act(observation))
        total += reward
        done = terminated or truncated
print(total / 5)
```

**Watch out.** Write the ten-line reflex agent before anything that learns. It checks that you understood the interface, and it is often hard to beat.

More: [Basic usage of Gymnasium](https://gymnasium.farama.org/introduction/basic_usage/)

## Uninformed search
Search without any idea where the goal is: the methods differ only in which open node they take next. With $b$ choices per step, a goal at depth $d$ and a deepest path of length $m$:

| Method | Takes next | Complete | Finds the cheapest | Time | Memory |
|---|---|---|---|---|---|
| Breadth-first | the shallowest | yes | if all steps cost the same | $b^d$ | $b^d$ |
| Depth-first | the deepest | not on endless paths | no | $b^m$ | $bm$ |
| Uniform-cost | the cheapest so far | yes | yes | grows with the cost | the same |
| Iterative deepening | depth 1, then 2, … | yes | if all steps cost the same | $b^d$ | $bd$ |

- **Complete**: it finds a solution if there is one. **Optimal**: the one it finds is the best.
- **Iterative deepening** repeats the upper levels, which costs little because nearly all nodes are in the last one. It has the memory of depth-first and the answer of breadth-first.
- **Remember visited states** in a set, or the same state is opened again and again.

```python
from collections import deque

def pour(state, size=(5, 3)):
    """Two jugs: fill one, empty one, or pour one into the other."""
    a, b = state
    ab, ba = min(a, size[1] - b), min(b, size[0] - a)
    return {(size[0], b), (a, size[1]), (0, b), (a, 0), (a - ab, b + ab), (a + ba, b - ba)} - {state}

def breadth_first(start, done):
    came, queue = {start: None}, deque([start])
    while queue:
        s = queue.popleft()
        if done(s):
            path = [s]
            while came[path[-1]] is not None:
                path.append(came[path[-1]])
            return path[::-1]
        for n in sorted(pour(s)):
            if n not in came:
                came[n] = s
                queue.append(n)

print(breadth_first((0, 0), lambda s: 4 in s))
```

**Watch out.** Uniform-cost search is done when the goal is *taken* from the queue, not when it is first seen. A cheaper way to it may still be waiting.

More: [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), “Solving Problems by Searching”

## Informed and heuristic search
Use an estimate $h$ of the distance that is left to look in the promising direction first.

A **heuristic** that never overestimates is *admissible*. If also $h(a) \le c(a, b) + h(b)$ along every edge, it is *consistent*, and A* never has to open a node twice. Good heuristics are exact answers to an easier problem: the distance if there were no walls.

- **Greedy** search takes the smallest $h$: quick, and often a poor path. **A\*** takes the smallest $g + h$, the cost so far plus the estimate, and finds the best path if $h$ never overestimates.
- **Heuristic design**: drop a rule of the problem and solve what remains exactly. The larger of two admissible heuristics is admissible too, and better than either. Closer to the truth means fewer nodes, but a slow $h$ can cost more than it saves.

```python
import heapq

GRID = ["S..#....",
        ".#.#.##.",
        ".#...#..",
        ".####.#.",
        "......#G"]

def astar(grid):
    find = lambda c: next((r, row.index(c)) for r, row in enumerate(grid) if c in row)
    start, goal = find("S"), find("G")
    h = lambda p: abs(p[0] - goal[0]) + abs(p[1] - goal[1])
    cost, heap = {start: 0}, [(h(start), start)]
    while heap:
        f, p = heapq.heappop(heap)
        if p == goal:
            return cost[p], len(cost)
        if f > cost[p] + h(p):
            continue  # an old entry: a shorter way here was found since
        for dr, dc in ((0, 1), (1, 0), (0, -1), (-1, 0)):
            q = r, c = p[0] + dr, p[1] + dc
            if 0 <= r < len(grid) and 0 <= c < len(grid[0]) and grid[r][c] != "#":
                if cost[p] + 1 < cost.get(q, float("inf")):
                    cost[q] = cost[p] + 1
                    heapq.heappush(heap, (cost[q] + h(q), q))
    return None

print("steps, squares seen:", astar(GRID))
```

**Watch out.** Too slow? Weighted A* ($g + 1.5h$) or beam search gives up a little quality for a lot of time. For large instances with a time limit, keep a complete answer at all times and improve it (hill climbing, simulated annealing).

More: [heapq](https://docs.python.org/3/library/heapq.html), [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), chapters 3 and 4

## Adversarial search
Two sides move in turn, and the other one wants the opposite. **Minimax** assumes the best reply; **alpha-beta** gives the same answer without looking at moves that can't matter.

- With good move ordering, alpha-beta looks twice as deep in the same time. Try captures, or the best move of the last iteration, first.
- **Iterative deepening**: search depth 1, 2, 3 … until the time is up. You always have a move, and the order gets better each time.
- Where the search stops, an **evaluation function** guesses who is ahead. That is a good place for a learned model.
- **Monte Carlo tree search** plays games to the end instead and spends its time on the moves that look promising. It suits games with many moves and no good evaluation.
- A **transposition table** remembers positions reached in another order.
- **Alpha-beta pruning** skips a move as soon as one reply shows it to be worse than a move already found.
- **Stochastic games** have dice: put *chance nodes* between the players, and take the average over their outcomes instead of the maximum or minimum (*expectiminimax*).
- **Search-depth trade-offs**: a deep search with a crude evaluation against a shallow one with a good evaluation. Search on while the position is unsettled, or the horizon hides the loss.

```python
from functools import lru_cache

LINES = [(0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6), (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6)]

@lru_cache(maxsize=None)
def value(board, me, alpha=-1, beta=1):
    """1 if the side to move can win, 0 for a draw, -1 if it loses."""
    other = "O" if me == "X" else "X"
    if any(all(board[i] == other for i in line) for line in LINES):
        return -1
    if " " not in board:
        return 0
    best = -1
    for i, square in enumerate(board):
        if square == " ":
            best = max(best, -value(board[:i] + me + board[i + 1:], other, -beta, -alpha))
            alpha = max(alpha, best)
            if alpha >= beta:
                break  # the other side would never let it come to this
    return best

print("perfect play:", value(" " * 9, "X"), "after a corner and an edge:", value("XO       ", "X"))
```

**Watch out.** Stop the clock before the limit, not at it. A move that comes late usually counts as a loss.

More: [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), “Adversarial Search and Games”

## Constraint satisfaction
Variables, the values each may take, and constraints between them: timetables, colourings, Sudoku. Don't try all combinations; make each choice shrink the others.

- **Backtracking**: assign one variable at a time, undo it when stuck.
- **Propagation**: after each assignment remove values that no longer fit. *Arc consistency* repeats that until nothing changes.
- **Order**: take the variable with the fewest values left (it fails early), and try the value that restricts the others least.
- **Local search** (min-conflicts) starts from a full, wrong assignment and repairs it. It is hard to beat on large, loose problems.
- With linear constraints and an objective, use a solver: `scipy.optimize.milp`.
- The **domains** are the sets of allowed values. **Constraint propagation** makes them smaller. The **ordering heuristics** above often gain more than faster code.

```python
import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp

# Three examiners, four rooms, one examiner in each room, nobody in more than two. Least walking in all.
walk = np.array([[4, 9, 3, 8], [7, 2, 6, 4], [5, 6, 9, 1]])
people, rooms = walk.shape
each_room = np.kron(np.ones(people), np.eye(rooms))
each_person = np.kron(np.eye(people), np.ones(rooms))
r = milp(walk.ravel(), integrality=np.ones(walk.size), bounds=Bounds(0, 1),
         constraints=[LinearConstraint(each_room, 1, 1), LinearConstraint(each_person, 0, 2)])
print(r.fun, r.x.reshape(walk.shape).argmax(0))
```

**Watch out.** Say constraints as tightly as you can. "At most two" as one sum is far quicker for a solver than a list of forbidden triples.

More: [milp](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.milp.html)

## Planning
Planning is search with structure. A state is a set of facts, and an action has **preconditions** (facts that must hold), an **add list** and a **delete list**. That description is enough to derive heuristics by machine.

- Searching **forwards** goes from the state to the goal; **backwards** (regression) starts from the goal and asks what had to be true before.
- A **planning graph** alternates layers of facts and actions. The layer in which all goals first appear together is a lower bound on the plan's length.
- **Ignore the delete lists** and you get the relaxed problem. Its plan is quick to find, and its length is the best-known heuristic.
- **State-space planning** is search over such states. **Goal regression** is the backward version, useful when few actions lead to the goal.
- **Relation between planning and search**: planning adds the structure, search does the work. A planner can guess good heuristics because it can look inside the actions.

```python
from collections import deque

# name: (needs, adds, deletes)
ACTIONS = {
    "take the key":  ({"at hall", "key in hall"}, {"have key"}, {"key in hall"}),
    "go to the lab": ({"at hall"}, {"at lab"}, {"at hall"}),
    "go back":       ({"at lab"}, {"at hall"}, {"at lab"}),
    "open the safe": ({"at lab", "have key"}, {"safe open"}, set()),
}

def plan(start, goal):
    start = frozenset(start)
    came, queue = {start: None}, deque([start])
    while queue:
        state = queue.popleft()
        if goal <= state:
            steps = []
            while came[state]:
                state, name = came[state]
                steps.append(name)
            return steps[::-1]
        for name, (needs, adds, deletes) in ACTIONS.items():
            if needs <= state:
                after = (state - deletes) | adds
                if after not in came:
                    came[after] = state, name
                    queue.append(after)

print(plan({"at hall", "key in hall"}, {"safe open", "at hall"}))
```

**Watch out.** A state must be hashable to be remembered: use a `frozenset` or a tuple, and leave out what doesn't matter for the goal.

More: [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), chapter 11

## Knowledge representation and logic
Say what is known as sentences, and derive what follows.

- **Propositional logic** has facts that are true or false. $A \Rightarrow B$ is the same as $\lnot A \lor B$, and only a true $A$ with a false $B$ breaks it.
- **First-order logic** adds objects, relations and the quantifiers $\forall$ and $\exists$. "Every student has a coach" is $\forall s\, \exists c\; \text{coach}(c, s)$; swap the quantifiers and it says that one coach has everybody.
- **Entailment** $KB \models \alpha$: $\alpha$ holds wherever $KB$ does. *Resolution* proves it by showing that $KB \land \lnot\alpha$ is impossible.
- **Rules** (if these facts, then that one) run *forwards* from the facts or *backwards* from the question.
- An **ontology** names the kinds of things and how they relate: a jeepney is a vehicle, a vehicle has a route.
- **Inference** in **rule systems** repeats "find a rule whose conditions hold, add its conclusion" until nothing new appears.
- **Limitations of symbolic representations**: every exception must be written down, nothing is "more or less" true, and somebody has to turn pictures and words into facts first.

```python
facts = {("parent", "Ana", "Ben"), ("parent", "Ben", "Cora"), ("parent", "Cora", "Dan")}

def step(facts):
    new = {("ancestor", a, b) for r, a, b in facts if r == "parent"}
    new |= {("ancestor", a, c) for r, a, b in facts if r == "parent"
            for s, b2, c in facts if s == "ancestor" and b2 == b}
    return facts | new

while (more := step(facts)) != facts:  # forward chaining, until nothing new follows
    facts = more
print(sorted(f for f in facts if f[0] == "ancestor"))
```

**Watch out.** Logic has no "probably", and one contradiction lets you prove anything. Where the world is noisy, use probabilities or combine rules with a learned model.

More: [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), chapters 7 to 10

## Probabilistic reasoning
A **Bayesian network** draws what depends on what. Each variable needs a table for its parents only, and the joint probability is the product of the tables: $P(x_1, \dots, x_n) = \prod_i P(x_i \mid \text{parents}(x_i))$.

- **Exact inference** sums over what you don't know (variable elimination). It is quick on trees and hard in general.
- **Approximate inference** draws samples: likelihood weighting, Gibbs sampling, particle filters.
- **Over time**: a *hidden Markov model* has a hidden state that moves and gives a noisy observation. *Filtering* asks where it is now, *smoothing* where it was, *Viterbi* for the likeliest path. With normal noise and linear motion, filtering is the **Kalman filter**.
- **Conditional independence**: once the parents are known, a variable doesn't depend on its other ancestors. That is what keeps the tables small.
- **Sequential belief updates**: yesterday's posterior is today's prior. Predict with the motion, correct with the observation, normalize.

```python
import numpy as np

move = np.array([[0.9, 0.1], [0.2, 0.8]])   # dry, rainy: tomorrow given today
seen = np.array([[0.8, 0.2], [0.1, 0.9]])   # no umbrella, umbrella: given the weather
days = [1, 1, 0, 1, 1]

belief = np.array([0.5, 0.5])
for umbrella in days:
    belief = (belief @ move) * seen[:, umbrella]  # predict, then weigh by what was seen
    belief /= belief.sum()
    print(umbrella, belief.round(3))
```

**Watch out.** In long sequences the products become zero: normalize at each step, as here, or add logarithms.

More: [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), chapters 12 to 14

## Decision theory
Probabilities say what may happen, a **utility** says how much you like it, and the best decision has the highest expected utility: $\arg\max_a \sum_s P(s)\, U(a, s)$.

- A concave utility is **averse to risk**: a sure 500 is better than an even chance of 1,000.
- For a classifier with costs, act when $P(\text{positive})$ is above $\dfrac{c_{FP}}{c_{FP} + c_{FN}}$, not above one half.
- The **value of information** is how much better you would decide on average if you knew. It is never negative, and it is the most you should pay for a test.
- **Decisions under uncertainty** need three lists: the actions, the possible states with their probabilities, and the utility of each pair. **Risk** is how much the outcome can differ from its average.

```python
import numpy as np

p_rain = 0.3
#                 dry, rain
gain = np.array([[100, -80],    # hold it outdoors
                 [40, 40]])     # hold it indoors
chance = np.array([1 - p_rain, p_rain])
expected = gain @ chance
print("expected", expected, "best", ["outdoors", "indoors"][expected.argmax()])
print("a perfect forecast is worth", gain.max(0) @ chance - expected.max())
```

**Watch out.** The metric is the utility in a contest. Predicting the mean is right for squared error, the median for absolute error, and a quantile where being too low costs more than being too high.

More: [Tuning the decision threshold](https://scikit-learn.org/stable/modules/classification_threshold.html)

## Multi-agent systems and game theory
When others decide too, the best action depends on theirs.

- A **Nash equilibrium**: nobody gains by changing alone. It may be mixed (random on purpose), there may be several, and it need not be good for anybody, as in the prisoner's dilemma.
- In **zero-sum games** the equilibrium is the minimax strategy, and a linear program finds it.
- **Mechanism design** turns it around: choose the rules so that selfish players do what you want. In a second-price auction, bidding your true value is best.
- **Decentralized** agents see only their own part. Agree on conventions in advance, or let them learn together.
- **Cooperation** needs a shared goal or a repeated game in which being nice pays; **competition** needs a strategy that can't be exploited. Many real cases mix the two. **Decentralized decision making** is all of that without anybody in charge.

```python
import numpy as np
from scipy.optimize import linprog

# Rock, paper, scissors, but winning with rock counts double. Rows: what I play.
A = np.array([[0, -1, 2], [1, 0, -1], [-2, 1, 0]])
n = len(A)
# Maximize v so that every reply gives me at least v.
r = linprog(np.r_[np.zeros(n), -1], A_ub=np.c_[-A.T, np.ones(n)], b_ub=np.zeros(n),
            A_eq=[np.r_[np.ones(n), 0]], b_eq=[1], bounds=[(0, 1)] * n + [(None, None)])
print("play", r.x[:n].round(3), "value", round(r.x[n], 3))
```

**Watch out.** The equilibrium is safe, not greedy. Against a weak opponent, a model of what they do wins more; against a strong one it can be exploited.

More: [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/), chapter 18
