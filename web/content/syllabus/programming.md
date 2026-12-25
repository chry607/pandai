# Programming, Data Handling, and Experimentation

The craft: getting data into shape, trying ideas quickly, and knowing which of them really helped. These topics decide more contests than the choice of model does.

## Python programming
Contest code should be short, correct and fast enough, in that order.

- Use what the language has: `collections.Counter`, `defaultdict` and `deque`, `itertools`, `heapq`, `bisect`, `functools.lru_cache`, `dataclasses`, `pathlib`.
- Looking something up in a `set` or `dict` takes the same time however large it is. In a `list` it takes longer the longer it is.
- Generators handle data that does not fit in memory.
- Measure before making something faster. The slow line is rarely the one you suspect.
- **Control flow and functions**: return early instead of nesting, one job per function. **Comprehensions** build a list, set or dict in one readable line; **iterators** hand out one item at a time.
- **Classes** pay off when data and functions belong together, as in a `Dataset`. **Modules** keep a notebook short: put shared code into a `.py` file. In a contest it goes into the one file you submit.
- **Exceptions**: catch the one you expect (`except ValueError`), never all of them, or you hide your own bugs.
- **Standard data structures**: `list` for order, `dict` for lookup, `set` for membership, `tuple` for fixed records, `heapq` for "the smallest next".
- **Profiling** with `cProfile` names the slow function; `%timeit` compares two versions of a line.

```python
import cProfile
import pstats
from collections import Counter
from functools import lru_cache

@lru_cache(maxsize=None)
def edits(a: str, b: str) -> int:
    """How many letters to insert, delete or change to get from a to b."""
    if not a or not b:
        return len(a) + len(b)
    return min(edits(a[1:], b) + 1, edits(a, b[1:]) + 1, edits(a[1:], b[1:]) + (a[0] != b[0]))

with cProfile.Profile() as profile:
    print(edits("kapitbahay", "kapitbisig"), Counter("kapitbahay").most_common(2))
pstats.Stats(profile).sort_stats("cumulative").print_stats(3)
```

**Watch out.** A mutable default (`def f(x, seen=[])`) is shared between calls. Write `seen=None` and make the list inside.

More: [The Python standard library](https://docs.python.org/3/library/index.html)

## NumPy and tensor manipulation
An array is one block of memory with one type. Work on whole arrays and the loop runs in C.

- **Broadcasting** lines up shapes from the right; a dimension of 1 is stretched. `(n, 1, d) - (1, m, d)` gives all pairs.
- **Indexing** with a slice gives a view on the same memory, with a list or a mask it gives a copy.
- **Axes**: `x.mean(axis=0)` removes the first dimension. `keepdims=True` keeps it as 1, which then broadcasts.
- `np.einsum` says a product in letters: `"ij,ij->i"` is one dot product for each row.
- **Reshaping** changes the view, not the order in memory: `reshape` to group, `transpose` or `permute` to swap dimensions. Confusing the two scrambles the data without an error.
- **Masking**: `x[x > 0]` picks, `np.where(mask, a, b)` chooses per element. **Reductions** (`sum`, `max`, `argmax`) take an `axis`.
- **Vectorized computation** and other multi-dimensional array operations look the same in PyTorch: `axis` is called `dim`, `keepdims` is `keepdim`.

```python
import numpy as np

rng = np.random.default_rng(0)
a, b = rng.normal(size=(500, 64)), rng.normal(size=(300, 64))

# Squared distances of all 150,000 pairs, without a loop and without a (500, 300, 64) array
d2 = (a**2).sum(1)[:, None] + (b**2).sum(1) - 2 * a @ b.T
nearest = np.argpartition(d2, 5, axis=1)[:, :5]  # the 5 nearest, in no order
order = np.take_along_axis(d2, nearest, 1).argsort(1)
nearest = np.take_along_axis(nearest, order, 1)
print(nearest.shape, np.allclose(d2[0, 0], ((a[0] - b[0]) ** 2).sum()))
```

**Watch out.** `(n,)` minus `(n, 1)` gives `(n, n)`, silently. It is the most common reason for a loss that makes no sense.

More: [Broadcasting](https://numpy.org/doc/stable/user/basics.broadcasting.html)

## Pandas and structured data
A table with named columns. Most tabular problems are won with `groupby`, `merge` and careful dates.

- `groupby(...).transform` gives a value for every row (the group's mean beside each member); `agg` gives one row per group.
- A `merge` with `validate="many_to_one"` stops when the keys are not what you think.
- `pd.to_datetime` with an explicit `format` is faster and does not guess.
- Text columns with few different values take a fraction of the memory as `category`.
- **Joins**: `how="left"` keeps every row of the left table; count the rows before and after. **Aggregation** with names: `agg(mean_fare=("fare", "mean"))`.
- **Missing values** (`isna`, `fillna`) and **categorical variables**: fix the categories on the training data, so that the test data get the same codes.
- **Time indices** allow `resample("1h")` and `rolling("7D")`.
- **Efficient input and output**: Parquet instead of CSV, only the columns you need, and types set while reading.

```python
import pandas as pd

rides = pd.DataFrame({
    "driver": ["a", "a", "b", "b", "b"],
    "start": pd.to_datetime(["2026-01-05 07:10", "2026-01-05 18:20", "2026-01-05 07:40", "2026-01-06 08:00", "2026-01-07 12:00"]),
    "minutes": [35, 60, 42, 38, 25],
}).sort_values("start")

rides["hour"] = rides.start.dt.hour
rides["weekday"] = rides.start.dt.day_name()
# The driver's earlier average. shift() keeps the ride itself out of its own feature.
rides["before"] = rides.groupby("driver").minutes.transform(lambda m: m.shift().expanding().mean())
drivers = pd.DataFrame({"driver": ["a", "b"], "years": [3, 11]})
print(rides.merge(drivers, on="driver", validate="many_to_one"))
```

**Watch out.** In pandas 3 a selection always behaves like a copy, so `df[mask]["x"] = 0` changes nothing. Write `df.loc[mask, "x"] = 0`.

More: [Group by](https://pandas.pydata.org/docs/user_guide/groupby.html), [Merging](https://pandas.pydata.org/docs/user_guide/merging.html)

## Visualization
Ten minutes of plots before the first model save an hour after it.

- The target's distribution first: skewed targets often want a logarithm, rare classes want another metric.
- A feature against the target, missing values against time, and train against test: a difference there is a warning.
- After training: the learning curves, the residuals against each feature, and the twenty worst predictions with their inputs.
- **Matplotlib** draws anything; **Seaborn** gives distributions, box plots, heat maps and pair plots in one line, straight from a table.
- **Embeddings**: reduce them to two dimensions, colour by class, and look for outliers and wrong labels. **Model behavior**: plot predictions against truth, and the prediction while one feature varies.

```python
import matplotlib
matplotlib.use("Agg")  # no window needed; leave it out in a notebook
import matplotlib.pyplot as plt
import numpy as np

rng = np.random.default_rng(0)
truth = rng.gamma(2, 20, 500)
guess = truth * 0.8 + 8 + rng.normal(0, 6, 500)

fig, (left, right) = plt.subplots(1, 2, figsize=(9, 3.5), layout="constrained")
left.hist(np.log1p(truth), bins=30)
left.set(title="Target, log scale", xlabel="log(1 + minutes)")
right.scatter(guess, truth - guess, s=6, alpha=0.5)
right.axhline(0, color="black", linewidth=1)
right.set(title="Residuals", xlabel="predicted", ylabel="truth minus prediction")
fig.savefig("look.png", dpi=120)
```

The tilt in the right plot says that the model stretches too little: a scaling step at the end would lower the error.

**Watch out.** A bar chart whose axis doesn't start at zero exaggerates. Two y-axes in one plot can show any relation you like.

More: [Matplotlib quick start](https://matplotlib.org/stable/users/explain/quick_start.html), [Seaborn tutorial](https://seaborn.pydata.org/tutorial.html)

## Scikit-learn and boosting libraries
Every scikit-learn model has `fit` and `predict`, every preprocessing step `fit` and `transform`. A `Pipeline` chains them, so one object can be cross-validated, tuned and saved. XGBoost, LightGBM and CatBoost follow the same interface.

- **Which one?** A linear model first, then boosted trees. LightGBM is quick on many rows, XGBoost a solid all-rounder, CatBoost good with categories and with its default settings.
- **Settings that matter** for boosting: the learning rate with early stopping, the number of leaves or the depth, the smallest leaf, and the share of rows and columns per tree.
- **Early stopping** needs validation rows of its own, which then can't judge the model.
- `ColumnTransformer` treats numbers and categories differently inside the pipeline.

```python
from lightgbm import LGBMClassifier
from sklearn.datasets import load_breast_cancer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import cross_val_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from xgboost import XGBClassifier

X, y = load_breast_cancer(return_X_y=True)
models = {
    "logistic": make_pipeline(StandardScaler(), LogisticRegression()),
    "LightGBM": LGBMClassifier(n_estimators=100, learning_rate=0.1, verbose=-1, n_jobs=2, random_state=0),
    "XGBoost": XGBClassifier(n_estimators=100, learning_rate=0.1, max_depth=4, n_jobs=2, random_state=0),
}
for name, model in models.items():
    print(name, cross_val_score(model, X, y, cv=5, scoring="roc_auc").mean().round(4))
```

**Watch out.** On small, clean tables the linear model may win, as it nearly does here. Always run it: it costs a second.

More: [Pipelines](https://scikit-learn.org/stable/modules/compose.html), [LightGBM parameters](https://lightgbm.readthedocs.io/en/stable/Parameters-Tuning.html)

## PyTorch fundamentals
Tensors that remember how they were made, modules that hold weights, and one loop that you will write in every contest. Learn it by heart, then change it.

- Model and batch must be on the same **device**.
- **Checkpoint** the best state, with the optimizer if you want to continue.
- **Seeds** make a run repeatable on the same machine, though not exactly the same on another one.
- **Tensors** are NumPy arrays that can live on a GPU. With `requires_grad=True` **autograd** follows them, and `backward()` fills `.grad`.
- **Modules** (`nn.Module`) hold parameters and define `forward`. Keep submodules in `nn.ModuleList`, not in a plain list, or the optimizer never sees them.
- A **Dataset** returns one example, a **DataLoader** makes shuffled batches of them. **Device placement**: `.to(device)`.
- **Training loops** use `model.train()`, **evaluation mode** `model.eval()` together with `torch.no_grad()`: dropout off, batch norm fixed, no graph kept.

```python
import torch
from torch import nn
from torch.utils.data import DataLoader, TensorDataset

torch.manual_seed(0)
device = "cuda" if torch.cuda.is_available() else "cpu"
X = torch.randn(2048, 20)
y = (X[:, 0] * X[:, 1] > 0).long()
train = DataLoader(TensorDataset(X[:1536], y[:1536]), batch_size=64, shuffle=True, pin_memory=device == "cuda")

net = nn.Sequential(nn.Linear(20, 128), nn.GELU(), nn.Linear(128, 2)).to(device)
epochs = 15
optimizer = torch.optim.AdamW(net.parameters(), lr=3e-3, weight_decay=0.01)
schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=epochs * len(train))
scaler = torch.amp.GradScaler(device, enabled=device == "cuda")
best = 0
for epoch in range(epochs):
    net.train()
    for xb, yb in train:
        with torch.autocast(device, dtype=torch.float16, enabled=device == "cuda"):
            loss = nn.functional.cross_entropy(net(xb.to(device)), yb.to(device))
        optimizer.zero_grad()
        scaler.scale(loss).backward()
        scaler.step(optimizer)
        scaler.update()
        schedule.step()
    net.eval()
    with torch.no_grad():
        right = (net(X[1536:].to(device)).argmax(1).cpu() == y[1536:]).float().mean().item()
    if right > best:
        best = right
        torch.save(net.state_dict(), "best.pt")
print("best", round(best, 3))
```

**Watch out.** `loss.item()` at every step makes the GPU wait. Collect losses as tensors and read them once per epoch.

More: [Automatic mixed precision](https://docs.pytorch.org/docs/stable/amp.html), [Reproducibility](https://docs.pytorch.org/docs/stable/notes/randomness.html)

## CPU/GPU execution
A GPU does many equal operations at once. It is quick when the batches are large and the data are already there, and idle when they aren't.

- **Move** the model once with `model.to(device)` and every batch with `x.to(device, non_blocking=True)`. Both must be on the same device.
- **Batch size**: raise it until the memory is nearly full, then a little less. With twice the batch, try a higher learning rate.
- **Mixed precision**: `torch.autocast` runs the heavy operations in 16 bits. With `float16`, as on the judge's T4, a `GradScaler` keeps small gradients from becoming zero.
- **Out of memory**: smaller batches with gradient accumulation, shorter or smaller inputs, `torch.inference_mode()` for validation, and `del` what you no longer need.
- **Find the bottleneck**: `nvidia-smi` shows how busy the GPU is. Low use means that loading is slow: more workers, cached inputs, `pin_memory=True`. High use means the model is what takes the time.

```python
import torch
from torch import nn

device = "cuda" if torch.cuda.is_available() else "cpu"
half = device == "cuda"
torch.manual_seed(0)
model = nn.Sequential(nn.Linear(32, 64), nn.ReLU(), nn.Linear(64, 1)).to(device)
opt = torch.optim.AdamW(model.parameters(), 1e-2)
scaler = torch.amp.GradScaler(device, enabled=half)
X = torch.randn(4096, 32)
y = X[:, :1] * 2 - X[:, 1:2]

parts = 4  # four batches of 64 act like one of 256
batches = [i for _ in range(5) for i in torch.randperm(4096).split(64)]
for step, i in enumerate(batches, 1):
    xb, yb = X[i].to(device), y[i].to(device)
    with torch.autocast(device, torch.float16, enabled=half):
        loss = nn.functional.mse_loss(model(xb), yb) / parts
    scaler.scale(loss).backward()
    if step % parts == 0:
        scaler.step(opt)
        scaler.update()
        opt.zero_grad(set_to_none=True)
print(device, round(loss.item() * parts, 3))
```

**Watch out.** A GPU works in the background, so timing one line measures nothing. Call `torch.cuda.synchronize()` before you read the clock.

More: [Automatic mixed precision](https://docs.pytorch.org/docs/stable/amp.html), [Performance tuning guide](https://docs.pytorch.org/tutorials/recipes/recipes/tuning_guide.html)

## Data processing
Bring every example into the form the model expects, with numbers learnt from the training rows only.

- **Normalization** brings values into a range such as 0 to 1, or a vector to length 1. **Standardization** subtracts the mean and divides by the deviation. With outliers, use the median and the quartiles (`RobustScaler`).
- **Imputation** fills gaps: the median, the most frequent value, the last known value in a series, or a model. Add a column that says what was filled.
- **Padding** brings sequences to one length, and a **mask** says which positions are real. The loss, the mean and the attention must all use the mask.
- **Tokenization** cuts text into pieces, **patching** cuts pictures or series into tiles, each of which becomes one input of a transformer.
- **Resampling** changes the rate of a signal, or how often rare rows are drawn. **Augmentation** makes new examples from old ones, in training only.

```python
import torch
from torch.nn.utils.rnn import pad_sequence

series = [torch.tensor([2.0, 4.0, 6.0]), torch.tensor([1.0]), torch.tensor([3.0, 5.0])]
x = pad_sequence(series, batch_first=True)
real = torch.arange(x.shape[1]) < torch.tensor([len(s) for s in series])[:, None]
print("wrong", x.mean(1).tolist())
print("right", ((x * real).sum(1) / real.sum(1)).tolist())

picture = torch.arange(3 * 32 * 32.0).view(3, 32, 32)
patches = picture.unfold(1, 8, 8).unfold(2, 8, 8).permute(1, 2, 0, 3, 4).flatten(0, 1).flatten(1)
print("16 patches of 8 × 8 × 3:", tuple(patches.shape))
```

**Watch out.** `fit_transform` on all rows leaks the test set's mean into training. Fit on the training part, then only `transform` the rest.

More: [Preprocessing](https://scikit-learn.org/stable/modules/preprocessing.html), [Imputation](https://scikit-learn.org/stable/modules/impute.html)

## Feature engineering
A model can only use what the columns say. Create compact, informative features: what somebody who knows the subject would look at.

- **Missing values**: fill them in and add a column that says it was missing, which is often information by itself. Boosted trees take them as they are.
- **Scaling** matters for linear models, SVMs, neighbours and networks, not for trees.
- **Categories**: one-hot when there are few, target encoding computed out of fold when there are many.
- **New features**: ratios, differences, counts, time since, aggregates per group.
- Put every step into a `Pipeline`, so that it is fitted on training rows only.
- **Beyond tables**: colour histograms and edges from images, word counts and lengths from text, spectral energies from audio, degree and neighbours' averages from graphs, lags and rolling means from time-series data. Or the vector of a pretrained model for any of them.

```python
import numpy as np
import pandas as pd
from sklearn.compose import make_column_transformer
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_val_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler, TargetEncoder

rng = np.random.default_rng(0)
n = 2000
df = pd.DataFrame({"route": rng.integers(0, 40, n).astype(str), "km": rng.gamma(2, 4, n), "load": rng.random(n)})
late = (rng.random(n) < 0.2 + 0.4 * (df.route.astype(int) % 3 == 0) + 0.02 * df.km).astype(int)
df.loc[rng.random(n) < 0.1, "km"] = np.nan

model = make_pipeline(
    make_column_transformer(
        (TargetEncoder(cv=StratifiedKFold(5)), ["route"]),
        (make_pipeline(SimpleImputer(add_indicator=True), StandardScaler()), ["km", "load"])),
    LogisticRegression())
print(cross_val_score(model, df, late, scoring="roc_auc", cv=5).mean().round(3))
```

**Watch out.** A category's mean target computed on the same rows leaks the answer. `TargetEncoder` avoids it inside `fit_transform`.

More: [Preprocessing](https://scikit-learn.org/stable/modules/preprocessing.html), [Pipelines](https://scikit-learn.org/stable/modules/compose.html)

## Validation and experimental design
Your own validation is worth more than the leaderboard, because you can ask it as often as you like. It must do to your model what the hidden data will do.

- **Split like the test**: by time if the test is later, by group (patient, driver, document) if the test has new ones, stratified if classes are rare.
- **Leakage** is information that will not be there: the future, a copy of the target, statistics computed on all rows, the same person on both sides. A score that is too good is leakage until you have shown otherwise.
- **Metrics**: F1 or average precision for rare classes, AUC for ranking, log loss for probabilities, MAE when outliers should not decide.
- **Calibration**: of all cases predicted at 80%, 80% should happen. Check it, and errors per subgroup too.
- **Change one thing at a time**, with the same folds and seeds, and write the result down.
- **Train, validation, test**: learn on the first, choose on the second, look at the third once. **Cross-validation** uses every row for both, at five times the price; **temporal splits** keep the order of time.
- **Ablation studies** take one part out at a time and measure what is lost. Parts that bring nothing go.
- **Prevention of data leakage** starts with the split: make it first, then fit every scaler, encoder and selection on the training part only.

```python
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import GroupKFold, KFold, cross_val_score

rng = np.random.default_rng(0)
patient = np.repeat(np.arange(60), 20)
sick = rng.integers(0, 2, 60)[patient]
# Features say who the patient is, and nothing about being sick.
X = rng.normal(size=(60, 8))[patient] + rng.normal(0, 0.3, (1200, 8))
model = RandomForestClassifier(100, random_state=0)
print("rows shuffled  ", cross_val_score(model, X, sick, cv=KFold(5, shuffle=True, random_state=0)).mean().round(2))
print("by the patient ", cross_val_score(model, X, sick, cv=GroupKFold(5), groups=patient).mean().round(2))
```

**Watch out.** The first score is a lie, and nothing in the code looks wrong. Ask of every data set: which rows belong together?

More: [Cross-validation](https://scikit-learn.org/stable/modules/cross_validation.html), [Metrics](https://scikit-learn.org/stable/modules/model_evaluation.html), [Calibration](https://scikit-learn.org/stable/modules/calibration.html)

## Metrics and error analysis
The metric says how good, the errors say what to do next. Write the contest's metric yourself first and check it on an example worked out by hand.

- **Confusion matrix**: the rows are the truth, the columns the predictions. Large numbers off the diagonal name the pairs that need work.
- **ROC curve**: found positives against false alarms at every threshold. **Precision-recall curve**: better for rare positives, since it ignores the many easy negatives.
- **Calibration curve**: among cases predicted at 70%, do 70% happen?
- **Subgroups**: compute the metric per site, class, length or time of day. A good average may hide one group on which the model fails.
- **Look at the worst errors** yourself, twenty at a time, and count the reasons. The most frequent reason is your next experiment.

```python
import numpy as np
from sklearn.datasets import load_digits
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import confusion_matrix, f1_score
from sklearn.model_selection import cross_val_predict

X, y = load_digits(return_X_y=True)
p = cross_val_predict(LogisticRegression(max_iter=2000), X / 16, y, cv=5, method="predict_proba")
guess = p.argmax(1)
wrong = confusion_matrix(y, guess)
np.fill_diagonal(wrong, 0)
a, b = np.unravel_index(wrong.argmax(), wrong.shape)
print("macro F1", round(f1_score(y, guess, average="macro"), 3), f"| most often {a} is taken for {b}: {wrong.max()} times")
print("surest mistakes, rows", np.argsort(np.where(guess == y, 0, p.max(1)))[-5:])
```

**Watch out.** Accuracy, macro F1 and micro F1 can choose different models. Compare models by the metric of the contest only.

More: [Metrics](https://scikit-learn.org/stable/modules/model_evaluation.html), [Calibration](https://scikit-learn.org/stable/modules/calibration.html)

## Hyperparameter optimization
Settings that training does not learn: learning rate, depth, penalty. Finding them is a search with an expensive, noisy objective.

- **Random search** beats a grid: with ten tries a grid of two settings sees about three values of each, random search ten.
- Search learning rates and penalties on a **log scale**.
- **Successive halving**: try many settings for a short time, give the best half more, and repeat.
- Decide the budget first. Half a contest spent on tuning is usually half a contest without a better feature.
- **Manual search** first: try the learning rate or depth by hand over three powers of ten, to see where anything happens. **Grid search** is fine for one or two settings.
- **Efficient search strategies** learn from the tries so far (Bayesian optimization) or stop bad ones early. **Early stopping** finds the number of steps or trees for free.
- **Fair model comparison**: give each model the same folds, the same number of tries and the same time. A tuned favourite against an untuned rival proves nothing.

```python
import warnings
from scipy.stats import loguniform, randint
from sklearn.datasets import make_classification
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.experimental import enable_halving_search_cv  # noqa: F401
from sklearn.model_selection import HalvingRandomSearchCV

X, y = make_classification(3000, 20, n_informative=6, random_state=0)
search = HalvingRandomSearchCV(
    HistGradientBoostingClassifier(random_state=0),
    {"learning_rate": loguniform(0.01, 0.5), "max_leaf_nodes": randint(4, 64), "l2_regularization": loguniform(1e-3, 10)},
    n_candidates=12, factor=3, resource="max_iter", min_resources=20, max_resources=180, cv=3, random_state=0)
search.fit(X, y)
print(round(search.best_score_, 3), search.best_params_)
```

**Watch out.** The best of a hundred validation scores is too good: part of it is luck. Keep rows aside that no choice was based on.

More: [Tuning hyperparameters](https://scikit-learn.org/stable/modules/grid_search.html)

## Reproducibility and code quality
You must be able to get your best result a second time, on the judge's machine, and to say which change produced it.

- **Seeds** for Python, NumPy and PyTorch, and `random_state` in scikit-learn. For exact repeats on a GPU also `torch.use_deterministic_algorithms(True)`, which is slower.
- **Configuration** in one place: a dataclass at the top, not numbers all over the code.
- **Log** one line per experiment: the settings, the validation score, the time. A JSON line in a file is enough.
- **Assertions** on shapes, missing values and the number of rows stop errors where they begin. A **test** on ten rows runs in a second and finds most bugs.
- **Notebooks**: restart and run all before you submit. Move what you use twice into a function.

```python
import json
import random
from dataclasses import asdict, dataclass
import numpy as np
import torch

@dataclass
class Config:
    seed: int = 0
    lr: float = 0.1
    epochs: int = 50

def seed_all(seed):
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)  # the GPUs too

def run(c):
    seed_all(c.seed)
    X = torch.randn(200, 3)
    y = X @ torch.tensor([1.0, -2.0, 0.5])
    w = torch.zeros(3, requires_grad=True)
    for _ in range(c.epochs):
        loss = ((X @ w - y) ** 2).mean()
        loss.backward()
        with torch.no_grad():
            w -= c.lr * w.grad
            w.grad.zero_()
    assert torch.isfinite(w).all(), "diverged"
    return loss.item()

a, b = run(Config()), run(Config())
assert a == b
print(json.dumps({**asdict(Config()), "loss": round(a, 6)}))
```

**Watch out.** A fixed seed makes a result repeatable, not true. Run a promising change with three seeds before you believe it.

More: [Reproducibility in PyTorch](https://docs.pytorch.org/docs/stable/notes/randomness.html)

## Efficient data pipelines
A GPU that waits for data is a slow CPU.

- **Cache** what is expensive and never changes: decoded images, tokens, features. Write `.npy` or Parquet once.
- **Memory-map** arrays larger than memory: `np.load(path, mmap_mode="r")` reads only the rows you touch.
- **Load in parallel**: `DataLoader(num_workers=…)`, `pin_memory=True` with a GPU.
- **Sparse** matrices for data that are mostly zeros, such as word counts.
- **Batch** by similar length to avoid padding, and measure where the time goes before changing anything.
- **Caching** and **memory mapping** save time and memory respectively. **Profiling** says which one you need: time each stage by itself, and check memory usage with `df.memory_usage(deep=True)` or `x.nbytes`.

```python
import time
import numpy as np
import polars as pl

n = 1_000_000
rng = np.random.default_rng(0)
pl.DataFrame({"stop": rng.integers(0, 500, n), "delay": rng.normal(3, 2, n)}).write_parquet("rides.parquet")

t = time.perf_counter()
late = (pl.scan_parquet("rides.parquet")  # reads nothing yet, then only what the answer needs
        .filter(pl.col("delay") > 5).group_by("stop").agg(pl.len().alias("late")).sort("late", descending=True).collect())
print(late.head(2).rows(), f"{time.perf_counter() - t:.2f} s")

np.save("features.npy", rng.normal(size=(100_000, 32)).astype("float32"))
features = np.load("features.npy", mmap_mode="r")
print(features[[5, 99_000]].shape, "read from", f"{features.nbytes / 1e6:.0f} MB on disk")
```

**Watch out.** On the judge you have 4 CPU cores. More workers than cores make loading slower.

More: [torch.utils.data](https://docs.pytorch.org/docs/stable/data.html), [Polars user guide](https://docs.pola.rs/)
