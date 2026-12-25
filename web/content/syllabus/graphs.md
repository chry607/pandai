# Graph Machine Learning and Geometric Deep Learning

Data in which the connections matter as much as the things: molecules, roads, friendships, power grids. PyTorch Geometric and DGL are not on the contest's list, so everything here is plain PyTorch, NumPy and SciPy.

## Graph representations
A graph is a set of **nodes** with features and a set of **edges** between them, perhaps with features of their own: a direction, a length, a kind.

- **Adjacency matrix** $A$: $n \times n$, a 1 where there is an edge. Handy for formulas, impossible for a million nodes.
- **Edge list**: two rows, *from* and *to*. The usual form for networks on graphs, since its size grows with the edges only.
- **Sparse matrix** (CSR): the edge list sorted by node. Quick for "who are the neighbours of 7?" and for products with vectors.
- **Undirected** graphs store each edge twice, once in each direction.
- **Batching**: put several graphs into one large graph without edges between them, by shifting the node numbers. A vector says which graph each node belongs to.

```python
import torch

def batch(graphs):
    """[(features, edges)] → one graph, and the graph of each node."""
    sizes = torch.tensor([len(x) for x, _ in graphs])
    shift = sizes.cumsum(0) - sizes
    x = torch.cat([x for x, _ in graphs])
    edges = torch.cat([e + s for (_, e), s in zip(graphs, shift)], 1)
    return x, edges, torch.repeat_interleave(torch.arange(len(graphs)), sizes)

both = lambda pairs: torch.tensor(pairs + [(b, a) for a, b in pairs]).T  # undirected
triangle = (torch.ones(3, 2), both([(0, 1), (1, 2), (2, 0)]))
path = (torch.zeros(4, 2), both([(0, 1), (1, 2), (2, 3)]))
x, edges, graph = batch([triangle, path])
A = torch.sparse_coo_tensor(edges, torch.ones(edges.shape[1]), (len(x), len(x)))
print("nodes", len(x), "edges", edges.shape[1], "graph of each node", graph.tolist())
print("degrees", torch.sparse.sum(A, 1).to_dense().tolist())
```

**Watch out.** Check whether the data hold each edge once or twice. Adding the other direction to edges that are there already counts them double.

More: [Graph Representation Learning](https://www.cs.mcgill.ca/~wlh/grl_book), chapter 1. PyTorch Geometric and DGL are not on the contest's list, so the notes here use plain PyTorch.

## Classical graph features
Numbers computed from the shape of the graph, for boosted trees. Quick, readable, and often close to a network.

- **Degree**: the number of neighbours. **Clustering coefficient**: how many of them know each other.
- **Centrality**: *closeness* (near to all), *betweenness* (on many shortest paths), *PageRank* (linked by important nodes).
- **Paths and components**: the distance to special nodes, the size of the connected component.
- **Neighbourhoods**: mean, maximum and count of the neighbours' features, over one and two steps.
- **Laplacian** $L = D - A$: $x^\top L x = \sum_{(i,j)} (x_i - x_j)^2$ measures how much $x$ changes along the edges. Its eigenvectors with the smallest eigenvalues separate loosely connected parts, and serve as positions of the nodes.
- **For a pair of nodes**: common neighbours, Jaccard, Adamic-Adar.

```python
import numpy as np
from scipy.sparse import csr_array, diags_array
from scipy.sparse.csgraph import connected_components, laplacian, shortest_path

rng = np.random.default_rng(0)
group = np.repeat([0, 1], 20)
p = np.where(group[:, None] == group, 0.35, 0.02)  # two circles of friends
upper = np.triu(rng.random((40, 40)) < p, 1)
A = csr_array((upper | upper.T).astype(float))

degree = A.sum(1)
triangles = (A @ A * A).sum(1) / 2
clustering = triangles / np.maximum(degree * (degree - 1) / 2, 1)
rank = np.full(40, 1 / 40)
for _ in range(50):  # PageRank
    rank = 0.15 / 40 + 0.85 * A.T @ (rank / np.maximum(degree, 1))
print("components", connected_components(A)[0], "| highest degree", int(degree.max()), "| longest path", shortest_path(A, unweighted=True)[np.isfinite(shortest_path(A, unweighted=True))].max())
second = np.linalg.eigh(laplacian(A).toarray())[1][:, 1]
found = second > 0
print("clustering", clustering.mean().round(2), "| the second eigenvector finds the groups:", max((found == group).mean(), (found != group).mean()))
```

**Watch out.** Compute features on the graph as it is known at prediction time. Edges that you must predict, or later ones, must not be counted.

More: [Graphs in SciPy](https://docs.scipy.org/doc/scipy/reference/sparse.csgraph.html), [Graph Representation Learning](https://www.cs.mcgill.ca/~wlh/grl_book), chapter 2

## Message passing
Each node collects messages from its neighbours, combines them and updates its own vector. One round is one layer:

$$h_v' = \text{update}\Big(h_v,\; \text{combine}_{u \to v}\; \text{message}(h_u, h_v, e_{uv})\Big)$$

- **Combining** must not depend on the order of the neighbours: sum, mean or maximum. So numbering the nodes differently changes nothing but the order of the outputs (*permutation equivariance*), and a result for the whole graph doesn't change at all (*permutation invariance*).
- **Sum** can count, **mean** sees shares, **maximum** sees what is there at all.
- **Receptive field**: after $k$ layers a node knows about everything within $k$ steps.
- **Oversmoothing**: with many layers all nodes become alike, because everybody averages with everybody. Two to four layers are usual; residual connections and joining the outputs of all layers help.

```python
import torch

def spread(x, edges, how="mean"):
    """What arrives at each node from its neighbours."""
    source, target = edges
    out = torch.zeros_like(x).index_add_(0, target, x[source])
    if how == "mean":
        out /= torch.bincount(target, minlength=len(x)).clamp(min=1)[:, None]
    return out

ring = torch.arange(8)
edges = torch.cat([torch.stack([ring, (ring + 1) % 8]), torch.stack([(ring + 1) % 8, ring])], 1)
x = torch.eye(8)

h = x
for layer in range(1, 41):
    h = (h + spread(h, edges)) / 2
    if layer in (1, 2, 40):
        print(f"layer {layer:2}: node 0 has heard of {int((h[0] > 0).sum())} nodes; nodes differ by {torch.cdist(h, h).max():.3f}")

new = torch.randperm(8, generator=torch.Generator().manual_seed(0))  # other numbers for the same nodes
old = new.argsort()
print("order doesn't matter:", torch.allclose(spread(x[old], new[edges])[new], spread(x, edges)))
```

**Watch out.** Direction counts. With `edges = (source, target)`, collecting at the source instead of the target passes the messages the wrong way, and on directed graphs nothing warns you.

More: [Neural message passing](https://arxiv.org/abs/1704.01212), [A gentle introduction to graph neural networks](https://distill.pub/2021/gnn-intro/)

## GNN architectures
All of them pass messages; they differ in how much each neighbour counts.

| Model | A neighbour's weight | Remember |
|---|---|---|
| **GCN** | $1/\sqrt{d_u d_v}$, fixed by the degrees | simple, a good first try |
| **GraphSAGE** | mean or maximum, joined with the node's own vector | works on nodes never seen, and with sampled neighbours |
| **GAT** | learnt attention between the two nodes | when neighbours differ in importance |
| **GIN** | sum, then a small network | best at telling shapes apart, for whole graphs |

- **Edge features**: put them into the message, $\text{MLP}(h_u, h_v, e_{uv})$. For molecules and roads they matter much.
- **Residual connections** and **normalization** (layer or batch norm) between the layers, as in other deep networks.
- **Compare with an MLP** that ignores the edges. If the graph doesn't help, something is wrong with it, or it isn't needed.

```python
import torch
from torch import nn

class SAGE(nn.Module):
    def __init__(self, a, b):
        super().__init__()
        self.own, self.others = nn.Linear(a, b), nn.Linear(a, b)

    def forward(self, x, edges):
        s, t = edges
        mean = torch.zeros_like(x).index_add_(0, t, x[s]) / torch.bincount(t, minlength=len(x)).clamp(min=1)[:, None]
        return self.own(x) + self.others(mean)

torch.manual_seed(0)
n = 600
y = torch.randint(3, (n,))
link = torch.rand(n, n) < torch.where(y[:, None] == y, 0.02, 0.002)  # like knows like
edges = (link | link.T).fill_diagonal_(False).nonzero().T
x = nn.functional.one_hot(y, 3) + 1.5 * torch.randn(n, 3)  # each node alone says little
train = torch.arange(n) < 60

def accuracy(use_graph):
    e = edges if use_graph else torch.empty(2, 0, dtype=torch.long)
    torch.manual_seed(0)
    a, b = SAGE(3, 32), SAGE(32, 3)
    opt = torch.optim.Adam([*a.parameters(), *b.parameters()], 0.01, weight_decay=5e-3)
    for _ in range(100):
        out = b(a(x, e).relu(), e)
        opt.zero_grad()
        nn.functional.cross_entropy(out[train], y[train]).backward()
        opt.step()
    return (out.argmax(1) == y)[~train].float().mean().item()

print(f"without edges {accuracy(False):.2f}, with edges {accuracy(True):.2f}")
```

**Watch out.** Averaging neighbours assumes that linked nodes are alike. Where opposites link (*heterophily*), keep the node's own vector apart from the neighbours', as GraphSAGE does.

More: [GCN](https://arxiv.org/abs/1609.02907), [GraphSAGE](https://arxiv.org/abs/1706.02216), [GAT](https://arxiv.org/abs/1710.10903), [GIN](https://arxiv.org/abs/1810.00826)

## Graph learning tasks
The same network gives a vector for each node. What you do with them depends on the question.

- **Nodes**: classify or predict a number, with a linear layer on each node's vector.
- **Links**: will these two be connected? Score a pair by the dot product, or by a small network on both vectors. **Edge prediction** gives a property of an existing edge, such as the travel time on a road.
- **Graphs**: pool all nodes into one vector, then classify: is this molecule toxic?
- **Embeddings** without labels: train the vectors so that nodes that meet on random walks are close (DeepWalk, node2vec), and use them as features.
- **Transductive**: the test nodes are in the graph during training, without labels. **Inductive**: new graphs or nodes come later. Split as the test does.

```python
import torch
from sklearn.metrics import roc_auc_score
from torch import nn

torch.manual_seed(0)
n = 300
place = torch.rand(n, 2)  # hidden: near nodes are linked
pairs = torch.combinations(torch.arange(n)).T
linked = torch.cdist(place, place)[pairs[0], pairs[1]] < 0.12
edges = pairs[:, linked][:, torch.randperm(int(linked.sum()))]
held, seen = edges[:, :150], edges[:, 150:]          # hide some links
none = pairs[:, ~linked][:, torch.randperm(int((~linked).sum()))]

z = nn.Parameter(torch.randn(n, 16) * 0.1)            # one vector per node
opt = torch.optim.Adam([z], 0.05)
score = lambda e: (z[e[0]] * z[e[1]]).sum(1)
for step in range(200):
    fake = none[:, 150 + torch.randint(none.shape[1] - 150, (seen.shape[1],))]  # as many non-links
    s = torch.cat([score(seen), score(fake)])
    loss = nn.functional.binary_cross_entropy_with_logits(s, torch.cat([torch.ones(seen.shape[1]), torch.zeros(fake.shape[1])]))
    opt.zero_grad()
    loss.backward()
    opt.step()
test = torch.cat([score(held), score(none[:, :150])]).detach()
print("AUC on hidden links", round(roc_auc_score([1] * 150 + [0] * 150, test), 3))
```

**Watch out.** In link prediction, take the hidden links out of the graph that passes messages, in both directions. Otherwise the model sees the answer.

More: [node2vec](https://arxiv.org/abs/1607.00653), [Link prediction with GNNs](https://arxiv.org/abs/1802.09691)

## Pooling and readout
To say something about a whole graph, turn its nodes, however many there are, into one vector.

- **Sum** keeps the size (more atoms, more mass), **mean** ignores it, **maximum** finds whether something occurs. Joining all three is a safe start.
- **Attention pooling** learns how much each node counts.
- **A virtual node** linked to all others carries global information in every layer, so that far nodes hear of each other.
- **Hierarchical pooling** merges groups of nodes step by step, as pooling in pictures does. It can help on large graphs, and is harder to train.
- Read out **every layer**, not only the last: early ones know the details, late ones the surroundings.

```python
import torch

def readout(h, graph, count):
    """h: nodes × d. graph: which graph each node belongs to."""
    index = graph[:, None].expand_as(h)
    total = torch.zeros(count, h.shape[1]).scatter_add_(0, index, h)
    size = torch.bincount(graph, minlength=count)[:, None]
    top = torch.full((count, h.shape[1]), -torch.inf).scatter_reduce_(0, index, h, "amax")
    return total, total / size, top

small = torch.tensor([[1.0, 0.0], [0.0, 1.0]])
h = torch.cat([small, small, small, torch.tensor([[1.0, 0.0], [1.0, 0.0]])])
graph = torch.tensor([0, 0, 1, 1, 1, 1, 2, 2])  # graph 1 is graph 0 twice; graph 2 has only one kind of node
for name, v in zip(("sum", "mean", "max"), readout(h, graph, 3)):
    print(f"{name:4}", v.tolist())
```

**Watch out.** The mean and the maximum can't tell graph 0 from graph 1 here. If size matters for the target, use the sum or add the number of nodes as a feature.

More: [How powerful are graph neural networks?](https://arxiv.org/abs/1810.00826)

## Graph construction
Often nobody gives you the graph. Which edges you draw then decides more than the network does.

- **Physical relations**: roads, pipes, bonds, wires. Use them where you have them.
- **Proximity**: link everything within a radius, or each node to its $k$ nearest. A radius leaves lonely nodes, $k$ neighbours reach too far where there are few.
- **Similarity**: link rows with similar features or correlated series, above a threshold.
- **Domain knowledge**: upstream and downstream, same teacher, same author.
- **Learnt**: let attention find the edges. That needs more data, and a start from a sensible graph helps.
- Give the edges **features**: distance, direction, kind. A common weight is $\exp(-d^2 / \sigma^2)$.

```python
import numpy as np
from scipy.spatial import cKDTree
from scipy.sparse import coo_array
from scipy.sparse.csgraph import connected_components

rng = np.random.default_rng(0)
town, farms = rng.normal(0, 0.5, (150, 2)), rng.uniform(-6, 6, (50, 2))
at = np.r_[town, farms]
tree = cKDTree(at)

near = tree.query_pairs(0.6, output_type="ndarray").T
_, who = tree.query(at, k=6)  # itself and five others
knn = np.stack([np.repeat(np.arange(200), 5), who[:, 1:].ravel()])
for name, (a, b) in {"radius 0.6": near, "5 nearest": knn}.items():
    A = coo_array((np.ones(len(a)), (a, b)), shape=(200, 200)).tocsr()
    A = ((A + A.T) > 0).astype(int)
    degree = A.sum(1)
    print(f"{name}: {A.nnz // 2} edges, {int((degree == 0).sum())} lonely nodes, most neighbours {degree.max()}, parts {connected_components(A)[0]}")
```

**Watch out.** "Among my five nearest" is not mutual. Decide whether to keep the direction, add the reverse, or keep only mutual pairs.

More: [Nearest neighbours in SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.spatial.cKDTree.html)

## Temporal and spatio-temporal graphs
Sensors on a road network, stations of a river, joints of a body: the graph says who influences whom, and the features change over time.

- **Shape**: (time, nodes, features) with one fixed list of edges.
- **Two steps in turn**: spread along the edges at each time, then along time at each node, with a GRU, a temporal convolution or attention.
- **Delays**: a jam reaches the next junction after some minutes. Several past steps as input let the model learn the delay.
- **Temporal message passing**: when the edges themselves come as events (A wrote to B at 10:02), a node may collect only from earlier events.
- **Baselines**: the last value, the same hour last week, and boosted trees with the neighbours' past values as features.

```python
import numpy as np
from sklearn.linear_model import Ridge

rng = np.random.default_rng(0)
T, n = 1500, 12
flow = np.zeros((T, n))  # stations along a river: each gets the water of the one above, two hours later
for t in range(2, T):
    rain = rng.gamma(0.3, 1.0, n)
    flow[t] = 0.3 * flow[t - 1] + rain * np.r_[4, np.full(n - 1, 0.2)]
    flow[t, 1:] += 0.65 * flow[t - 2, :-1]

def table(neighbours):
    rows, target, when = [], [], []
    for t in range(4, T - 1):
        for v in range(1, n):
            own = flow[t - 3:t + 1, v]
            rows.append(np.r_[own, flow[t - 3:t + 1, v - 1]] if neighbours else own)
            target.append(flow[t + 1, v])
            when.append(t)
    return np.array(rows), np.array(target), np.array(when)

for name, use in [("own past", False), ("own past and the station above", True)]:
    X, y, when = table(use)
    past = when < 1200  # train on the earlier part
    print(name, "R²", round(Ridge().fit(X[past], y[past]).score(X[~past], y[~past]), 2))
```

**Watch out.** Split by time, the same moment for all nodes. A split by node lets the neighbours tell the answer.

More: [Diffusion convolutional recurrent network](https://arxiv.org/abs/1707.01926), [Spatio-temporal graph convolution](https://arxiv.org/abs/1709.04875)

## Heterogeneous and dynamic graphs
Real graphs hold several kinds of things: students, courses and teachers; *attends*, *teaches*, *requires*. And they change.

- **Node types** have different features: first bring each type to the same width with a layer of its own.
- **Relations**: one weight matrix per kind of edge (*R-GCN*), then add up what arrives. With many kinds, share: $W_r = \sum_b a_{rb} V_b$.
- **Paths of relations** (student → course → student) give simple features and simple graphs: "took the same course".
- **Dynamic graphs**: nodes and edges appear and vanish. Take *snapshots* per day, or a list of events with times, and keep a memory per node.
- **In practice**: a dictionary with one edge list per relation, and one table of features per type.

```python
import torch
from torch import nn

class Relational(nn.Module):
    """One round of messages with a layer for each relation."""
    def __init__(self, sizes, relations, d):
        super().__init__()
        self.own = nn.ModuleDict({t: nn.Linear(s, d) for t, s in sizes.items()})
        self.via = nn.ModuleDict({f"{a}-{r}-{b}": nn.Linear(sizes[a], d, bias=False) for a, r, b in relations})

    def forward(self, x, edges):
        out = {t: layer(x[t]) for t, layer in self.own.items()}
        for (a, r, b), (s, t) in edges.items():
            count = torch.bincount(t, minlength=len(x[b])).clamp(min=1)[:, None]
            out[b] = out[b] + torch.zeros_like(out[b]).index_add_(0, t, self.via[f"{a}-{r}-{b}"](x[a][s])) / count
        return out

x = {"student": torch.randn(5, 4), "course": torch.randn(3, 7)}
attends = torch.tensor([[0, 0, 1, 2, 3, 4], [0, 1, 1, 1, 2, 2]])
requires = torch.tensor([[0], [2]])  # course 0 is needed for course 2
edges = {("student", "attends", "course"): attends,
         ("course", "attended_by", "student"): attends.flip(0),
         ("course", "needed_for", "course"): requires}
torch.manual_seed(0)
out = Relational({"student": 4, "course": 7}, edges, 16)(x, edges)
print({t: tuple(v.shape) for t, v in out.items()})
```

**Watch out.** Messages go only where there are edges. Without the reverse relation `attended_by`, students would never hear from their courses.

More: [R-GCN](https://arxiv.org/abs/1703.06103), [Temporal graph networks](https://arxiv.org/abs/2006.10637)

## Scalability and implementation
With a million nodes, neither the matrix nor all vectors of all layers fit into memory. Neighbourhoods grow quickly: with 20 neighbours each, three layers reach 8,000 nodes.

- **Sparse operations**: `index_add_` and `scatter_reduce_` on edge lists, or products with a sparse matrix. Time and memory grow with the edges.
- **Neighbour sampling** (GraphSAGE): for each node of the batch take at most 10 to 25 random neighbours per layer. The cost per batch is then bounded.
- **Cluster batches**: cut the graph into dense pieces and train on a few at a time.
- **Precompute**: spread the features two or three steps once, without weights (*SGC*), store them, and train an ordinary model on the rows. Hard to beat for its price.
- **Loading**: keep the features memory-mapped and read only the rows of the sampled nodes.

```python
import numpy as np
from scipy.sparse import csr_array

rng = np.random.default_rng(0)
n, m = 200_000, 2_000_000
A = csr_array((np.ones(m, "float32"), (rng.integers(0, n, m), rng.integers(0, n, m))), shape=(n, n))

def sample(nodes, k):
    """Up to k neighbours of each node, as edges, without a loop over the nodes."""
    start, degree = A.indptr[nodes], np.diff(A.indptr)[nodes]
    has = degree > 0
    pick = start[has, None] + (rng.random((has.sum(), k)) * degree[has, None]).astype(int)
    return A.indices[pick].ravel(), np.repeat(nodes[has], k)

batch = rng.choice(n, 512, replace=False)
layer, seen = batch, batch
for k in (10, 10):
    source, target = sample(layer, k)
    layer = np.unique(source)
    seen = np.union1d(seen, layer)
    print("edges", len(source), "nodes so far", len(seen), "of", n)

x = rng.normal(size=(n, 16)).astype("float32")
spread = A @ (A @ x)  # two steps for all nodes at once
print("precomputed", spread.shape, f"| the full matrix would take {n * n * 4 / 1e9:.0f} GB")
```

**Watch out.** Sampling makes predictions noisy. For the final prediction use all neighbours, one layer after the other for all nodes.

More: [GraphSAGE](https://arxiv.org/abs/1706.02216), [Simplifying graph convolutional networks](https://arxiv.org/abs/1902.07153), [Cluster-GCN](https://arxiv.org/abs/1905.07953)

## Domain and physical constraints
What you know about the world need not be learnt from data. Build it into the edges, the network or the loss.

- **Directional flow**: water runs downhill and current along the wire. Use directed edges, with separate weights for the two directions.
- **Conservation**: what flows into a junction flows out. Add the violation to the loss, or correct the output so that it holds exactly.
- **Topology-aware losses**: punish differences along edges where neighbours should agree, or count a broken connection more than a wrong pixel.
- **Symmetry**: turning or moving a molecule doesn't change its energy. Use distances and angles instead of coordinates.
- **Units and limits**: a load can't be negative, a probability not above 1. Choose the last layer accordingly.

```python
import numpy as np

# Pipes between five junctions. One row per junction: +1 the pipe arrives, -1 it leaves.
pipes = [(0, 1), (0, 2), (1, 3), (2, 3), (3, 4), (1, 2)]
B = np.zeros((5, 6))
for i, (a, b) in enumerate(pipes):
    B[a, i], B[b, i] = -1, 1
demand = np.array([-10.0, 2, 1, 3, 4])  # 10 enter at junction 0, the rest is used

rng = np.random.default_rng(0)
kernel = np.linalg.svd(B)[2][np.linalg.matrix_rank(B):]
truth = np.linalg.lstsq(B, demand, rcond=None)[0] + kernel.T @ rng.normal(size=len(kernel))
guess = truth + rng.normal(0, 0.8, 6)  # what a network predicts
fixed = guess - np.linalg.pinv(B) @ (B @ guess - demand)  # the nearest flow that conserves water
for name, f in [("predicted", guess), ("corrected", fixed)]:
    print(f"{name}: water lost {np.abs(B @ f - demand).sum():.2f}, error {np.sqrt(((f - truth) ** 2).mean()):.2f}")
```

**Watch out.** A constraint that is only nearly true, such as pipes that leak, belongs in the loss with a weight, not in the network as a law.

More: [Physics-informed neural networks](https://arxiv.org/abs/1711.10561), [E(n) equivariant graph networks](https://arxiv.org/abs/2102.09844)
