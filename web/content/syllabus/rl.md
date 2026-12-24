# Reinforcement Learning and Sequential Decision Making

Learning by acting. There are no labels, only a reward that may come late, and what you see next depends on what you do.

## Multi-armed bandits
One state, several actions with unknown rewards. Each try either uses what you know or finds out more.

- **Regret** is what you lost against always taking the best arm. A good method's regret grows like $\log T$.
- **ε-greedy**: a random arm with probability ε. Simple, and it goes on wasting tries for ever unless ε falls.
- **UCB**: take the arm with the highest $\bar{x}_a + \sqrt{2 \ln t / n_a}$, so arms that were hardly tried get the benefit of the doubt. A constant below 2 explores less, and often does better.
- **Thompson sampling**: draw a value from what you believe of each arm and take the best. Often the best in practice.
- This **exploration-exploitation trade-off** runs through all of reinforcement learning. **Upper-confidence ideas** (UCB) answer it with optimism: what is uncertain might be good.

```python
import numpy as np

rng = np.random.default_rng(0)
p, T = np.array([0.40, 0.45, 0.55]), 5000

def play(choose):
    wins, tries = np.zeros(3), np.zeros(3)
    for t in range(T):
        a = choose(wins, tries, t)
        wins[a] += rng.random() < p[a]
        tries[a] += 1
    return T * p.max() - tries @ p  # expected regret

methods = {
    "epsilon-greedy": lambda w, n, t: rng.integers(3) if rng.random() < 0.1 or n.min() == 0 else (w / n).argmax(),
    "UCB": lambda w, n, t: n.argmin() if n.min() == 0 else (w / n + np.sqrt(2 * np.log(t) / n)).argmax(),
    "Thompson": lambda w, n, t: rng.beta(w + 1, n - w + 1).argmax(),
}
for name, choose in methods.items():
    print(f"{name:15}", np.mean([play(choose) for _ in range(10)]).round(1))
```

**Watch out.** If rewards drift over time, old tries mislead. Use a sliding window or a constant step size instead of the plain mean.

More: [Sutton and Barto](http://incompleteideas.net/book/the-book-2nd.html), chapter 2

## Markov decision processes
The formal picture of acting over time: **states**, **actions**, **transitions** $P(s' \mid s, a)$, **rewards** and a **discount** $\gamma$. **Markov** means that the state holds all that matters for what comes next.

- The **return** is $G_t = r_{t+1} + \gamma r_{t+2} + \gamma^2 r_{t+3} + \dots$ With $\gamma = 0.99$ you look about 100 steps ahead.
- **Episodic** tasks end, and at the end nothing follows. **Continuing** ones need $\gamma < 1$ or an average reward.
- A **policy** $\pi(a \mid s)$ says what to do in each state. Solving the process means finding the policy with the highest expected return.
- To write a problem down, fix in this order: what the agent sees, what it can do, what is rewarded and when it ends.

```python
import numpy as np

# A small walk: 0 and 4 are the ends, arriving at 4 pays 1. Step left or right by chance.
P = np.zeros((5, 5))
for s in (1, 2, 3):
    P[s, s - 1] = P[s, s + 1] = 0.5
r = P[:, 4].copy()  # the expected reward of the next step
for gamma in (1.0, 0.9):
    print(gamma, np.linalg.solve(np.eye(5) - gamma * P, r).round(3))
```

**Watch out.** If the observation leaves something out, such as a velocity, the process isn't Markov. Stack the last few observations, or carry a state along.

More: [Sutton and Barto](http://incompleteideas.net/book/the-book-2nd.html), chapter 3

## Value functions and Bellman equations
A value is a promise about the future: the return you can expect from here. The **Bellman equations** say that such promises must agree with each other from one step to the next.

- **State value** $V^\pi(s)$: the expected return from $s$ when you follow $\pi$. **Action value** $Q^\pi(s, a)$: take $a$ first, then follow $\pi$.
- **Expectation equation**: $V^\pi(s) = \sum_a \pi(a \mid s) \sum_{s'} P(s' \mid s, a)\,[r + \gamma V^\pi(s')]$. It is linear, so for few states you can solve it exactly.
- **Optimality equation**: $V^*(s) = \max_a \sum_{s'} P(s' \mid s, a)\,[r + \gamma V^*(s')]$. The best policy takes the action that reaches the maximum.
- **Fixed point**: put any guess into the right side and the error shrinks by at least $\gamma$. Repeat, and you arrive at the one solution, wherever you started.
- With $Q^*$ you can act without knowing the transitions: take $\arg\max_a Q^*(s, a)$.

```python
import numpy as np

# Two states, two actions. P[a, s, s'] and R[a, s].
P = np.array([[[0.9, 0.1], [0.2, 0.8]], [[0.3, 0.7], [0.6, 0.4]]])
R = np.array([[1.0, 0.0], [0.0, 2.0]])
gamma = 0.9

V = np.array([100.0, -100.0])  # an absurd guess
for step in range(1, 201):
    new = (R + gamma * P @ V).max(0)
    if step in (1, 2, 3, 50, 200):
        print(step, new.round(3), "change", np.abs(new - V).max().round(4))
    V = new

best = (R + gamma * P @ V).argmax(0)
Pb, Rb = P[best, [0, 1]], R[best, [0, 1]]
print("policy", best, "solved exactly", np.linalg.solve(np.eye(2) - gamma * Pb, Rb).round(3))
```

**Watch out.** After the last state of an episode there is no next value. A forgotten zero there spoils all values before it.

More: [Sutton and Barto](http://incompleteideas.net/book/the-book-2nd.html), chapter 3

## Dynamic programming
When the transitions and rewards are given, no learning is needed: compute the best policy.

- **Policy evaluation** applies the Bellman equation until the values settle.
- **Policy iteration** evaluates, then acts greedily on the result, and repeats. Few rounds, each expensive.
- **Value iteration** does both at once: $V(s) \leftarrow \max_a \sum_{s'} P\,[r + \gamma V(s')]$. Many cheap rounds; the error shrinks by $\gamma$ each time.
- Too many states? Look ahead only from where you are: Monte Carlo tree search, or model predictive control.
- Policy iteration and **value iteration when a model is known** both reach the best policy. They are also the yardstick for learning methods on small problems.

```python
import gymnasium as gym
import numpy as np

env = gym.make("FrozenLake-v1", is_slippery=True)
n, k = env.observation_space.n, env.action_space.n
P, R = np.zeros((n, k, n)), np.zeros((n, k))
for s, actions in env.unwrapped.P.items():
    for a, outcomes in actions.items():
        for p, s2, r, done in outcomes:
            R[s, a] += p * r
            P[s, a, s2] += p * (not done)  # nothing follows the end

V, gamma = np.zeros(n), 0.99
while True:
    Q = R + gamma * P @ V
    if np.abs(Q.max(1) - V).max() < 1e-10:
        break
    V = Q.max(1)
print("value at the start", V[0].round(3), "best actions", Q.argmax(1)[:4])
```

**Watch out.** Write the model as arrays, as here. A Python loop over states and actions is a hundred times slower.

More: [Sutton and Barto](http://incompleteideas.net/book/the-book-2nd.html), chapter 4

## Monte Carlo and temporal-difference learning
Without a model, estimate values from episodes you played.

- **Monte Carlo**: the average of the returns that followed. Unbiased, high variance, and you wait for the end.
- **Temporal difference**: $V(s) \leftarrow V(s) + \alpha\,[r + \gamma V(s') - V(s)]$. It learns at every step from its own estimate (*bootstrapping*): some bias, much less variance.
- **n-step** returns and **TD(λ)** lie between the two. Values of λ around 0.9 to 0.95 usually do best.
- This is **prediction from experience**: the policy is fixed, only its value is wanted. Changing the policy as well is *control*, the next topic.
- **Eligibility-trace intuition**: each visited state keeps a fading mark. When a surprise comes, all marked states share it, the recent ones most. TD(λ) works like that.

```python
import numpy as np

rng = np.random.default_rng(0)
truth = np.arange(1, 6) / 6  # a walk over 1..5, starting at 3; stepping off the right end pays 1

def walk():
    s, path = 3, []
    while 1 <= s <= 5:
        path.append(s)
        s += rng.choice((-1, 1))
    return path, float(s == 6)

errors = {"Monte Carlo": [], "TD(0)": []}
for run in range(50):
    mc, td = np.full(7, 0.5), np.full(7, 0.5)
    td[[0, 6]] = 0, 1  # the end is worth its reward
    for episode in range(60):
        path, G = walk()
        for s, s2 in zip(path, path[1:] + [6 if G else 0]):
            mc[s] += 0.03 * (G - mc[s])
            td[s] += 0.10 * (td[s2] - td[s])
    errors["Monte Carlo"].append(np.sqrt(((mc[1:6] - truth) ** 2).mean()))
    errors["TD(0)"].append(np.sqrt(((td[1:6] - truth) ** 2).mean()))
print({k: np.mean(v).round(3) for k, v in errors.items()})
```

**Watch out.** After the last step there is no next state. Leaving $\gamma V(s')$ in there teaches wrong values from the end backwards. When an episode was only cut off by a time limit, though, the next state does count.

More: [Sutton and Barto](http://incompleteideas.net/book/the-book-2nd.html), chapters 5 to 7

## Control methods
Learn $Q(s, a)$ and act on it, better and better.

- **SARSA** learns the value of what it does, exploring included (*on-policy*). It keeps away from the cliff.
- **Q-learning** learns the value of the best action whatever it does: $Q(s,a) \leftarrow Q(s,a) + \alpha\,[r + \gamma \max_{a'} Q(s', a') - Q(s,a)]$ (*off-policy*). So it can learn from old data or from somebody else's play.
- **Exploration**: ε from 1 down to 0.05, or optimistic starting values, or a bonus for states rarely seen.
- The maximum over noisy estimates is too high. **Double Q-learning** picks with one table and values with another.
- **On-policy vs off-policy learning**: on-policy is steadier, off-policy uses data again and learns from others, but is easier to upset.
- **Exploration strategies** beyond ε: sample in proportion to $e^{Q/\tau}$, or count visits and give rare states a bonus.

```python
import gymnasium as gym
import numpy as np

rng = np.random.default_rng(0)
env = gym.make("CliffWalking-v1")
Q = np.zeros((env.observation_space.n, env.action_space.n))
for episode in range(500):
    s, _ = env.reset(seed=episode)
    done, epsilon = False, max(0.05, 1 - episode / 200)
    while not done:
        a = rng.integers(4) if rng.random() < epsilon else Q[s].argmax()
        s2, r, terminated, truncated, _ = env.step(a)
        Q[s, a] += 0.5 * (r + 0.99 * Q[s2].max() * (not terminated) - Q[s, a])
        s, done = s2, terminated or truncated

s, _ = env.reset(seed=0)
total, done = 0, False
while not done and total > -200:
    s, r, done, _, _ = env.step(Q[s].argmax())
    total += r
print("return without exploring", total)  # -13 is the best there is
```

**Watch out.** Judge the policy without exploration, in episodes of its own. The rewards during training include the random moves.

More: [Sutton and Barto](http://incompleteideas.net/book/the-book-2nd.html), chapter 6

## Function approximation and deep RL
With too many states for a table, a network estimates $Q(s, a)$. Two things then go wrong, and DQN answers both.

- **Correlated data**: neighbouring steps are alike. A *replay buffer* mixes old and new ones, and uses each several times.
- **Moving targets**: the network chases its own output. A *target network*, a copy that is updated slowly, holds still.
- Bootstrapping, off-policy data and function approximation together can diverge (the *deadly triad*). Watch the size of the Q values: if they grow without the return growing, that is it.
- Use the Huber loss, clip gradients, scale rewards to around 1.
- **Tabular vs neural approximation**: a table learns each state by itself and is sure to settle. A network carries over to similar states, and has the **instability sources** named here. Below some 100,000 states take the table.

```python
import random
from collections import deque
import gymnasium as gym
import numpy as np
import torch
from torch import nn

random.seed(0), np.random.seed(0), torch.manual_seed(0)
env = gym.make("CartPole-v1")
make = lambda: nn.Sequential(nn.Linear(4, 128), nn.ReLU(), nn.Linear(128, 2))
net, target = make(), make()
target.load_state_dict(net.state_dict())
optimizer = torch.optim.Adam(net.parameters(), lr=1e-3)
buffer, returns, step = deque(maxlen=20_000), [], 0
for episode in range(180):
    s, _ = env.reset(seed=episode)
    total, done = 0, False
    while not done:
        with torch.no_grad():
            a = env.action_space.sample() if random.random() < max(0.05, 1 - step / 3000) else net(torch.tensor(s)).argmax().item()
        s2, r, terminated, truncated, _ = env.step(a)
        buffer.append((s, a, r, s2, terminated))
        s, done, total, step = s2, terminated or truncated, total + r, step + 1
        if step > 500:
            S, A, R, S2, end = (torch.tensor(np.array(c), dtype=torch.float32) for c in zip(*random.sample(buffer, 64)))
            with torch.no_grad():  # double DQN: the net picks, the target values
                goal = R + 0.99 * (1 - end) * target(S2).gather(1, net(S2).argmax(1, keepdim=True))[:, 0]
            loss = nn.functional.smooth_l1_loss(net(S).gather(1, A.long()[:, None])[:, 0], goal)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            for old, new in zip(target.parameters(), net.parameters()):
                old.data.lerp_(new.data, 0.01)
    returns.append(total)
print("first 20 episodes", np.mean(returns[:20]), "last 20", np.mean(returns[-20:]))
```

**Watch out.** The return can fall apart late in training. Test the policy now and then, and keep the best one, not the last one.

More: [Playing Atari with deep RL](https://arxiv.org/abs/1312.5602)

## Policy-gradient and actor-critic methods
Improve the policy itself: make actions that did better than expected more likely. $\nabla J = E[\nabla \log \pi(a \mid s)\, A(s, a)]$, where the **advantage** $A$ is the return minus what was expected.

- **REINFORCE** uses the whole return. Correct, and very noisy; subtracting a baseline lowers the noise and changes nothing else.
- **Actor-critic** learns the baseline $V(s)$ too, and mixes step lengths with *generalized advantage estimation* (λ = 0.95).
- **PPO** reuses each batch for several updates, and cuts off the gain once the policy has moved 20% away. It is the usual first choice.
- An **entropy bonus** keeps the policy from settling too early.
- Continuous actions: let the network give the mean of a normal distribution.
- **Actor-critic structure**: the actor picks actions, the critic says how much better they went than usual. **Entropy regularization** is the usual name for the entropy bonus.
- **PPO intuition**: take the largest step that the data can still justify, and no larger.

```python
import gymnasium as gym
import numpy as np
import torch
from torch import nn
from torch.distributions import Categorical

torch.manual_seed(0)
env = gym.make("CartPole-v1")
actor = nn.Sequential(nn.Linear(4, 64), nn.Tanh(), nn.Linear(64, 2))
critic = nn.Sequential(nn.Linear(4, 64), nn.Tanh(), nn.Linear(64, 1))
optimizer = torch.optim.Adam([*actor.parameters(), *critic.parameters()], lr=3e-3)
s, _ = env.reset(seed=0)
total, returns = 0, []
for update in range(30):
    S, A, R, end = [], [], [], []
    for _ in range(1024):
        a = Categorical(logits=actor(torch.tensor(s))).sample().item()
        S.append(s), A.append(a)
        s, r, terminated, truncated, _ = env.step(a)
        total += r
        R.append(r), end.append(terminated or truncated)
        if end[-1]:
            returns.append(total)
            total, (s, _) = 0, env.reset()
    S, A = torch.tensor(np.array(S)), torch.tensor(A)
    with torch.no_grad():
        V = critic(torch.cat([S, torch.tensor(s)[None]]))[:, 0]
        old = Categorical(logits=actor(S)).log_prob(A)
    adv, last = torch.zeros(1024), 0.0
    for t in reversed(range(1024)):  # generalized advantage estimation
        going = 1.0 - end[t]
        last = R[t] + 0.99 * V[t + 1] * going - V[t] + 0.99 * 0.95 * going * last
        adv[t] = last
    goal, adv = adv + V[:-1], (adv - adv.mean()) / adv.std()
    for i in torch.cat([torch.randperm(1024) for _ in range(6)]).split(128):
        now = Categorical(logits=actor(S[i]))
        ratio = (now.log_prob(A[i]) - old[i]).exp()
        gain = torch.min(ratio * adv[i], ratio.clamp(0.8, 1.2) * adv[i]).mean()
        loss = -gain + 0.5 * (critic(S[i])[:, 0] - goal[i]).pow(2).mean() * 0.01 - 0.01 * now.entropy().mean()
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
print("first 20 episodes", np.mean(returns[:20]), "last 20", np.mean(returns[-20:]))
```

**Watch out.** Policy gradients need data from the current policy. Throw a batch away after its few updates.

More: [PPO](https://arxiv.org/abs/1707.06347), [The 37 implementation details of PPO](https://iclr-blog-track.github.io/2022/03/25/ppo-implementation-details/)

## Reward design and curriculum learning
The agent does what you reward, not what you meant.

- Reward the **goal**, not the steps you imagine towards it. A boat rewarded for hitting targets circles round three of them for ever.
- **Sparse** rewards are hard to find by chance. Help with a curriculum, demonstrations or a bonus for new states.
- **Shaping** that is safe: add $\gamma \Phi(s') - \Phi(s)$ for any function $\Phi$, such as how close the goal is, if $\Phi$ is 0 where the episode ends. It can't change which policy is best.
- **Constraints**: a penalty, a rule that removes forbidden actions (set their logits to $-\infty$), or both. Masking is better where it is possible.
- In a contest the score is fixed. What you train on need not be the score, only lead to it.
- **Legality constraints**: make illegal moves impossible instead of expensive.
- **Staged objectives**: first reach any goal, then quickly, then cheaply. Move on when the present stage succeeds most of the time.
- **Unintended incentives**: ask of each reward term how a lazy agent would collect it without doing the job.

```python
import numpy as np

rng = np.random.default_rng(0)
N, goal, gamma = 12, 11, 0.95  # a corridor; only the far end pays

def learn(shaped, episodes=60):
    Q, steps = np.zeros((N, 2)), []
    phi = lambda s: s / N if shaped and s != goal else 0.0
    for _ in range(episodes):
        s, t = 0, 0
        while s != goal and t < 500:
            a = rng.integers(2) if rng.random() < 0.1 or Q[s, 0] == Q[s, 1] else Q[s].argmax()
            s2 = max(0, s + (1 if a else -1))
            r = float(s2 == goal) + gamma * phi(s2) - phi(s)
            Q[s, a] += 0.5 * (r + gamma * Q[s2].max() * (s2 != goal) - Q[s, a])
            s, t = s2, t + 1
        steps.append(t)
    return np.sum(steps)

for shaped in (False, True):
    print("shaped" if shaped else "sparse", "steps in 60 episodes", np.mean([learn(shaped) for _ in range(20)]))
```

**Watch out.** Watch the agent play. A rising reward with odd behaviour is a hole in the reward.

More: [Policy invariance under reward transformations](https://people.eecs.berkeley.edu/~pabbeel/cs287-fa09/readings/NgHaradaRussell-shaping-ICML1999.pdf)

## Imitation, offline, and model-based RL
Three ways to need fewer tries in the real environment.

- **Behaviour cloning**: supervised learning from an expert's states to actions. Small mistakes lead to states the expert never saw, where it does worse still. *DAgger* asks the expert about the states you actually reach.
- **Offline RL**: a fixed data set, no new tries. Q-learning overrates actions that are not in the data, so stay close to them: penalize unseen actions (CQL), or clone only the good ones, weighted by advantage.
- **Model-based**: learn the dynamics $s' = f(s, a)$, then plan in the model or train on its data. Its errors add up, so plan a few steps, do the first, and plan again. An ensemble shows where the model doesn't know.
- **Offline data limitations**: nobody can tell what an action does that the data never show. Good coverage matters more than good play.
- **Planning with models** may use random shooting: try 500 action sequences in the model, do the first step of the best.
- **Sim-to-real intuition**: a policy trained in one exact simulator breaks in reality. Vary masses, delays and noise in training, so that reality looks like one more variation.

```python
import gymnasium as gym
import numpy as np
from sklearn.linear_model import LogisticRegression

expert = lambda s: int(s[2] + 0.5 * s[3] > 0)

def play(policy, episodes, env=gym.make("CartPole-v1")):
    states, total = [], 0
    for e in range(episodes):
        s, _ = env.reset(seed=e)
        done = False
        while not done:
            states.append(s)
            s, r, terminated, truncated, _ = env.step(policy(s))
            total, done = total + r, terminated or truncated
    return np.array(states), total / episodes

S = play(expert, 1)[0][:40]  # forty steps of an expert, nothing else
for turn in range(4):
    clone = LogisticRegression(C=1000).fit(S, [expert(s) for s in S])
    seen, score = play(lambda s: int(clone.predict(s[None])[0]), 3)
    print("turn", turn, "return", round(score, 1))
    S = np.r_[S, seen[:400]]  # DAgger: ask the expert about the states the clone got into
```

**Watch out.** Offline, you can't try the policy, and its own value estimate is too rosy. Compare candidates by something outside of it, such as a model fitted to held-out episodes.

More: [DAgger](https://arxiv.org/abs/1011.0686), [Offline RL: a tutorial](https://arxiv.org/abs/2005.01643)

## RL evaluation and reproducibility
Returns are noisy: the same code with another seed can be twice as good.

- Run at least five **seeds** and say so. Report the median or the interquartile mean with an interval, not the best run.
- Separate **training** episodes from **test** episodes: other seeds, no exploration, a fixed policy.
- Compare **distributions** of returns, not only means. An agent that wins big half of the time and crashes otherwise has a fine mean.
- **Sample efficiency**: how much experience to reach a level. **Stability**: how far it falls back from its best.
- **Multiple seeds** also for the baselines, with the same number of steps and the same tuning: **fair comparisons** need both. **Ablations** show which part of a method does the work.

```python
import numpy as np
from scipy.stats import bootstrap, trim_mean

rng = np.random.default_rng(0)
a = rng.normal(180, 40, 8)  # final returns of 8 seeds
b = np.where(rng.random(8) < 0.75, rng.normal(230, 20, 8), rng.normal(60, 20, 8))
iqm = lambda x, axis=-1: trim_mean(x, 0.25, axis=axis)  # the mean of the middle half
for name, x in [("A", a), ("B", b)]:
    ci = bootstrap((x,), iqm, vectorized=True, rng=0).confidence_interval
    print(name, "middle", iqm(x).round(0), "95% between", ci.low.round(0), "and", ci.high.round(0), "worst", x.min().round(0))
```

**Watch out.** The interval of three seeds covers almost everything. If two methods overlap, you don't know yet which is better.

More: [Deep RL at the edge of the statistical precipice](https://arxiv.org/abs/2108.13264)

## Multi-agent reinforcement learning
Several learners in one environment. To each of them the others are part of the environment, and that environment keeps changing.

- **Independent learners** ignore that. It is the simplest baseline and works more often than it should.
- **Centralized training, decentralized execution**: during training a critic sees everything, while each actor uses only its own observation, so it can act alone later.
- **Cooperative**: one reward for all raises the question who earned it. Value decomposition (VDN, QMIX) splits it up.
- **Competitive**: train against copies of yourself, and against older ones too, or you go round in circles, as in rock, paper, scissors.
- Share one network among like agents, with the agent's number as an input.
- **Cooperative and competitive settings** differ in the reward only: shared, or opposite. **Non-stationarity** is the trouble common to both, since old experience describes opponents who no longer exist.

```python
import numpy as np

rng = np.random.default_rng(0)
A = np.array([[0, -1, 1], [1, 0, -1], [-1, 1, 0]])  # rock, paper, scissors: what the row player wins

def fictitious_play(rounds):
    """Each side answers how the other has played so far."""
    counts = [rng.random(3), rng.random(3)]
    for _ in range(rounds):
        mine, theirs = (c / c.sum() for c in counts)
        counts[0][(A @ theirs).argmax()] += 1
        counts[1][(-mine @ A).argmax()] += 1
    return counts[0] / counts[0].sum()

print("after 10 rounds", fictitious_play(10).round(2), "after 20,000", fictitious_play(20_000).round(2))
```

**Watch out.** Beating your own last version says little. Keep a pool of opponents, with simple scripted ones among them, and measure against all.

More: [Multi-agent reinforcement learning: foundations and modern approaches](https://www.marl-book.com/)
