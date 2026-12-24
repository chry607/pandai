# Mathematical, Statistical, and Optimization Foundations

The mathematics under everything else. Nobody asks for proofs in a contest, but you need to see quickly why a loss explodes, which shape is wrong, and how much a score can be trusted.

## Linear algebra
A data set is a matrix: a row for each example, a column for each feature. A layer is a matrix product, and much of machine learning asks which directions in that space matter.

- **Shapes.** $(n, d)(d, k) \to (n, k)$. Write the shape of an array in a comment and most bugs show themselves.
- **Rank.** The number of independent directions. When columns depend on each other, $X^\top X$ has no inverse: add a ridge term or use a least squares solver.
- **SVD.** $X = U \Sigma V^\top$. The $k$ largest singular values give the best approximation of rank $k$. On centred data, the rows of $V^\top$ are the principal components.
- **Dot products.** For vectors of length 1 the dot product is the cosine similarity.
- **Norms** measure size: $\lVert x \rVert_2 = \sqrt{\sum x_i^2}$, $\lVert x \rVert_1 = \sum |x_i|$. The **projection** of $x$ on a unit vector $u$ is $(x \cdot u)\,u$: the part of $x$ in that direction.
- **Eigenvectors** keep their direction under a square matrix, $Av = \lambda v$, and the **eigenvalue** $\lambda$ says how much they are stretched. The **singular value decomposition** (SVD) does the like for any matrix.
- **Tensors** are arrays with more dimensions. Matrix multiplication then works on the last two, and the others are a batch.

```python
import numpy as np

rng = np.random.default_rng(0)
X = rng.normal(size=(200, 5)) @ rng.normal(size=(5, 30))  # rank 5, spread over 30 columns
U, s, Vt = np.linalg.svd(X, full_matrices=False)
k = int((s > 1e-8 * s[0]).sum())
approx = (U[:, :k] * s[:k]) @ Vt[:k]
print(k, np.abs(X - approx).max())

y = X @ rng.normal(size=30)
w, *_ = np.linalg.lstsq(X, y, rcond=None)  # fine, although X.T @ X has no inverse
print(np.abs(X @ w - y).max())
```

**Watch out.** To solve $Ax = b$ use `np.linalg.solve(A, b)`. Computing the inverse first is slower and less exact.

More: [numpy.linalg](https://numpy.org/doc/stable/reference/routines.linalg.html)

## Calculus and automatic differentiation
Training follows the gradient: the vector of partial derivatives, which points where the loss grows fastest. The chain rule turns the derivative of a long computation into a product of local ones, and backpropagation is that rule applied from the end to the start.

- Useful ones by heart: $\sigma'(x) = \sigma(x)(1 - \sigma(x))$, and for softmax with cross-entropy the gradient at the logits is $p - y$.
- The **Jacobian** holds the first derivatives of a vector function, the **Hessian** the second derivatives of a scalar one. Its eigenvalues say how curved the loss is, and so how large a step may be.
- At a minimum the gradient is zero. It is also zero at saddle points, which are far more common in many dimensions.
- **Automatic differentiation** records the operations as a **computational graph** and walks back through it. The gradient is exact up to rounding, and costs a few times as much as the function itself.

When you write a gradient by hand, compare it with finite differences.

```python
import torch

def loss(w):
    return torch.log(1 + torch.exp(-(X @ w) * y)).mean()

torch.manual_seed(0)
X, y = torch.randn(50, 3).double(), torch.randint(0, 2, (50,)).double() * 2 - 1
w = torch.randn(3, dtype=torch.double, requires_grad=True)
loss(w).backward()

by_hand = -(X * (y * torch.sigmoid(-(X @ w) * y))[:, None]).mean(0)
eps = 1e-6
numeric = torch.stack([(loss(w + eps * e) - loss(w - eps * e)) / (2 * eps) for e in torch.eye(3).double()])
print(torch.allclose(w.grad, by_hand), torch.allclose(w.grad, numeric, atol=1e-6))
```

**Watch out.** Check gradients in double precision. In single precision the difference drowns in rounding.

More: [Automatic differentiation in PyTorch](https://docs.pytorch.org/docs/stable/autograd.html)

## Probability
A random variable has a distribution; the rest is bookkeeping about what you know.

- **Conditional probability** and **Bayes' rule**: $P(A \mid B) = \dfrac{P(B \mid A)\,P(A)}{P(B)}$. A test that is 99% right about a disease that one person in a thousand has is wrong about most people it flags.
- **Expectation** is linear, always: $E[X + Y] = E[X] + E[Y]$. **Variances** add only for uncorrelated variables.
- Distributions to know: Bernoulli and binomial (counts of successes), categorical, Poisson (events in a stretch of time), normal, exponential (waiting times), beta (belief about a probability).
- **Independence** makes a joint probability a product. Take logarithms, or the product becomes zero in floating point.
- **Covariance** says whether two variables move together, **correlation** is the same on a scale from −1 to 1. Zero doesn't mean independent.
- **Sampling**: averages of $n$ draws approach the expectation, with an error that shrinks like $1/\sqrt{n}$. That is all there is to a Monte Carlo estimate.

```python
import numpy as np

rng = np.random.default_rng(0)
sick = rng.random(1_000_000) < 0.001
flagged = np.where(sick, rng.random(sick.size) < 0.99, rng.random(sick.size) < 0.01)
print("simulated", sick[flagged].mean())
print("by Bayes ", 0.99 * 0.001 / (0.99 * 0.001 + 0.01 * 0.999))
```

**Watch out.** If you can't work a probability out, simulate it, as above. It also catches mistakes in the ones you did work out.

More: [scipy.stats](https://docs.scipy.org/doc/scipy/reference/stats.html)

## Statistics and estimation
You see a sample and want to say something about the world it came from.

- An **estimator** has a bias (off on average) and a variance (jumps with the sample). Its squared error is $\text{bias}^2 + \text{variance}$.
- **Maximum likelihood** picks the parameters under which the data are most probable. For normal errors that is least squares, for classes it is cross-entropy.
- The **standard error** of a mean is $s/\sqrt{n}$: four times the data for half the error.
- The **bootstrap** gives an interval for any statistic: resample the rows with replacement, compute it again, take the middle 95%.
- A **p-value** is the chance of a result at least this extreme if nothing were going on. It is not the chance that nothing is going on.
- The **bias-variance trade-off**: a simple model is wrong in the same way each time, a flexible one differently each time. The best lies between.
- A 95% **confidence interval** comes from a procedure that catches the true value in 95% of samples. A **hypothesis test** asks the same question the other way round: could chance alone explain the difference? To compare two models, test the differences row by row.

```python
import numpy as np
from sklearn.metrics import f1_score

rng = np.random.default_rng(0)
truth = rng.random(400) < 0.3
guess = np.where(rng.random(400) < 0.85, truth, ~truth)

scores = []
for _ in range(1000):
    rows = rng.integers(0, 400, 400)
    scores.append(f1_score(truth[rows], guess[rows]))
print(f"F1 {f1_score(truth, guess):.3f}, 95% between {np.quantile(scores, 0.025):.3f} and {np.quantile(scores, 0.975):.3f}")
```

**Watch out.** With 400 validation rows the interval is wide. An improvement of 0.005 there is noise.

More: [Bootstrap in SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.bootstrap.html)

## Information theory
Information is surprise: an event with probability $p$ carries $-\log p$.

- **Entropy** $H(p) = -\sum p \log p$: the average surprise, largest when everything is equally likely.
- **Cross-entropy** $H(p, q) = -\sum p \log q$: the average surprise if you believe $q$. Minimizing it is maximum likelihood.
- **KL divergence** $D(p \,\|\, q) = H(p, q) - H(p) \ge 0$: the extra cost of believing $q$. It is not symmetric.
- **Mutual information**: how much knowing one variable says about another. It is zero only if they are independent, so it also finds relations that are not linear.
- **In learning**: classifiers minimize the cross-entropy, trees split where the entropy falls most, distillation and variational autoencoders minimize a KL divergence. Their use as learning objectives is why the same few formulas keep coming back.

```python
import numpy as np
from sklearn.feature_selection import mutual_info_regression

p, q = np.array([0.7, 0.2, 0.1]), np.array([0.5, 0.3, 0.2])
print("H(p)", -(p * np.log(p)).sum().round(3), "KL", (p * np.log(p / q)).sum().round(3), (q * np.log(q / p)).sum().round(3))

rng = np.random.default_rng(0)
x = rng.uniform(-1, 1, 2000)
y = x**2 + rng.normal(0, 0.05, 2000)
print("correlation", np.corrcoef(x, y)[0, 1].round(3),
      "mutual information", mutual_info_regression(x[:, None], y, random_state=0).round(2))
```

**Watch out.** Log loss punishes certainty: one answer with probability 0 for the true class makes it infinite. Clip probabilities, and soften a model that is too sure.

More: [Mutual information for features](https://scikit-learn.org/stable/modules/feature_selection.html)

## Optimization
Training is a walk downhill on the loss.

- **First order**: gradient descent. A *mini-batch* gives a noisy but cheap direction; momentum averages it, Adam scales it for each parameter.
- **Second order**: Newton's method and L-BFGS use the curvature and need few steps. They suit small, smooth problems on all the data.
- **Zeroth order**: only values, no gradient. Use it for thresholds, blending weights and simulators: Nelder-Mead, differential evolution, random search.
- **Constraints**: project back, penalize, or change variables. A softmax gives weights that are positive and add to one.
- The **learning rate** is the setting that matters most. If the loss jumps or grows, divide it by three; if it falls slowly and steadily, multiply it.
- **Stochastic gradient descent** uses one batch per step. **AdamW** is Adam with weight decay done right, and the usual choice for networks. **Learning-rate schedules** start with a warm-up and end with small steps.
- **Convergence diagnostics**: plot the loss on a log scale, watch the norm of the gradient, and start from several points. Different end values mean several minima.

```python
import numpy as np
from scipy.optimize import minimize

rng = np.random.default_rng(0)
truth = rng.normal(size=500)
models = np.stack([truth + rng.normal(0, s, 500) for s in (0.5, 0.6, 1.0)])

def error(z):
    w = np.exp(z) / np.exp(z).sum()  # positive, adds to 1
    return ((w @ models - truth) ** 2).mean()

r = minimize(error, np.zeros(3), method="Nelder-Mead")
w = np.exp(r.x) / np.exp(r.x).sum()
print("best single", ((models - truth) ** 2).mean(1).min().round(3), "blend", round(r.fun, 3), w.round(2))
```

**Watch out.** Find blending weights on out-of-fold predictions. On training predictions the most overfitted model gets all the weight.

More: [scipy.optimize](https://docs.scipy.org/doc/scipy/reference/optimize.html)

## Numerical computation
Computers round. `float32` keeps about 7 digits, `float64` about 16, and `float16` about 3 with nothing above 65,504.

- **Overflow**: `exp(1000)` is infinite. Subtract the maximum before a softmax, and use `logsumexp`, `log1p`, `expm1`.
- **Cancellation**: the difference of two nearly equal numbers keeps only the digits in which they differ.
- **Conditioning**: a matrix with condition number $10^k$ costs about $k$ digits when you solve with it.
- **Iterative methods** stop when the change is small compared with the size of the value, not when it is zero.
- **Floating-point behavior**: $0.1 + 0.2 \ne 0.3$, and adding a small number to a huge one may change nothing.
- **Numerical stability**: prefer the stable implementations of common operations (`logsumexp`, `log_softmax`, `solve`, `hypot`) to the formula from the book.
- **Computational complexity**: a sort costs $n \log n$, all pairs $n^2$, a matrix product $n^3$. **Vectorization** makes the constant small, not the power. **Memory use** is part of it: 100,000 × 100,000 numbers in `float32` are 40 GB.

```python
import numpy as np
from scipy.special import log_softmax

z = np.array([1000.0, 1001.0, 1002.0])
with np.errstate(all="ignore"):
    print(np.exp(z) / np.exp(z).sum())  # nan
print(np.exp(log_softmax(z)))

x = np.float32(1e-8)
print(np.log(1 + x), np.log1p(x))  # the first has lost everything
```

**Watch out.** Comparing floats with `==` is a bug waiting to happen. Use `np.isclose` or `np.allclose`. If a loss becomes `nan`, look for a logarithm of zero, a division by zero or half precision.

More: [What every computer scientist should know about floating-point arithmetic](https://docs.oracle.com/cd/E19957-01/806-3568/ncg_goldberg.html)

## Discrete mathematics and graphs
Sets, counting, recursion and graphs. A graph is a set of nodes and edges: roads, friendships, molecules, dependencies.

- Breadth-first search finds the fewest steps, Dijkstra the shortest path with non-negative weights, a topological order the sequence in which dependencies can be met.
- Know what grows how: $\binom{n}{2}$ pairs, $2^n$ subsets, $n!$ orders. $n = 20$ is fine for subsets and hopeless for orders.
- **Dynamic programming** solves overlapping subproblems once: edit distance, knapsack, sequence alignment.
- Features from graphs: degree, number of common neighbours, component size, PageRank.
- **Relations** pair things up: symmetric ones give undirected graphs, orders give graphs without cycles. **Combinatorics** counts: $n!$ orders, $\binom{n}{k}$ choices.
- **Graph terminology**: *degree* (edges at a node), *path*, *cycle*, *connected component*, *tree* (connected, no cycle). **Adjacency representations**: a matrix is quick to ask, a list of neighbours small to store.

```python
import numpy as np
from scipy.sparse import csr_array
from scipy.sparse.csgraph import connected_components, dijkstra

#             from, to, minutes
roads = np.array([(0, 1, 4), (0, 2, 1), (2, 1, 2), (1, 3, 5), (4, 5, 3)])
G = csr_array((roads[:, 2], (roads[:, 0], roads[:, 1])), shape=(6, 6))
minutes, before = dijkstra(G, directed=False, indices=0, return_predecessors=True)
print(minutes)  # inf: no way there

path = [3]
while path[-1] != 0:
    path.append(int(before[path[-1]]))
print(path[::-1], connected_components(G, directed=False)[0], "components")
```

**Watch out.** A Python loop over a million edges takes seconds. `scipy.sparse.csgraph` does it in milliseconds.

More: [Graphs in SciPy](https://docs.scipy.org/doc/scipy/reference/sparse.csgraph.html)

## Advanced statistical foundations
A prediction without an idea of its error is half an answer.

- **Maximum a posteriori** estimation adds a prior. A normal prior on the weights is ridge regression, a Laplace prior is the lasso.
- **Bayesian** models give a distribution. Gaussian processes do it for small data, with a wider band where there is none.
- **Prediction intervals** from any model: quantile regression, an ensemble's spread, or *conformal prediction*, which widens an interval until it held for the wanted share of held-out rows.
- **Many comparisons**: try 40 ideas on noise and two look significant at 5%. Divide the threshold by the number of tries (Bonferroni), or confirm on fresh data.
- **Multiple testing** is the name for that problem; the false discovery rate (Benjamini-Hochberg) is a milder remedy than Bonferroni.
- **Uncertainty quantification** at an applied level: say whether the doubt comes from noise in the data, which more rows don't remove, or from the model not knowing, which they do.

```python
import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor

rng = np.random.default_rng(0)
x = rng.uniform(0, 10, (3000, 1))
y = np.sin(x[:, 0]) + rng.normal(0, 0.1 + 0.05 * x[:, 0])
fit, hold, test = slice(0, 1500), slice(1500, 2250), slice(2250, None)

low, high = (HistGradientBoostingRegressor(loss="quantile", quantile=q, random_state=0).fit(x[fit], y[fit]) for q in (0.05, 0.95))
miss = np.maximum(low.predict(x[hold]) - y[hold], y[hold] - high.predict(x[hold]))
wider = np.quantile(miss, 0.9 * (1 + 1 / len(miss)))  # conformal: as much wider as held-out rows needed
inside = (y[test] >= low.predict(x[test]) - wider) & (y[test] <= high.predict(x[test]) + wider)
print("covers", inside.mean().round(3), "of new rows; wanted 0.9")
```

**Watch out.** Conformal intervals hold on average over data like the held-out rows. After a shift, or for one small group, they need not.

More: [Gaussian processes](https://scikit-learn.org/stable/modules/gaussian_process.html)
