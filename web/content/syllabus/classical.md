# Classical Statistical Learning

Models from before deep learning, and still the best choice for tables. They train in seconds, so you can try many ideas.

## Problem formulation
Before the model comes the question: what goes in, what comes out, and how is it scored? The same data can be put in several ways, and some of them are much easier.

- **Regression**: a number. **Classification**: one of a few classes, or several labels at once.
- **Ranking**: an order. Only the comparisons matter, not the values: learn from pairs, or fit relevance and sort.
- **Clustering**: groups without labels. **Density estimation**: how likely is a point? **Anomaly detection**: which points are unlikely?
- **Structured prediction**: an output with parts that depend on each other, such as tags of a sentence, boxes in a picture or a path. Predict the parts, then make them fit together with a rule or a search.
- **Turn it round**: ordered grades as regression with cut-offs, a duration as "is it over yet?" per day, a match between two things as classification of pairs.

```python
import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier, HistGradientBoostingRegressor
from sklearn.metrics import cohen_kappa_score
from sklearn.model_selection import cross_val_predict

rng = np.random.default_rng(0)
X = rng.normal(size=(3000, 5))
grade = np.digitize(X[:, 0] + 0.5 * X[:, 1] + rng.normal(0, 0.7, 3000), [-1.2, -0.3, 0.3, 1.2])  # 0 to 4, ordered
as_class = cross_val_predict(HistGradientBoostingClassifier(random_state=0), X, grade, cv=5)
as_number = cross_val_predict(HistGradientBoostingRegressor(random_state=0), X, grade, cv=5).round().clip(0, 4)
for name, guess in [("five classes", as_class), ("one number  ", as_number)]:
    print(name, round(cohen_kappa_score(grade, guess.astype(int), weights="quadratic"), 3))
```

**Watch out.** Read the metric before you choose the form. This one punishes a mistake of two grades four times as much as one of one, and only the regression knows that grades have an order.

More: [Choosing the right estimator](https://scikit-learn.org/stable/machine_learning_map.html)

## Linear regression
Fit $\hat{y} = Xw + b$ so that the squared errors are as small as possible (**least squares**). It has an exact solution, takes a moment, and is the baseline to beat.

- Change the target when its shape asks for it: fit $\log(1 + y)$ for skewed amounts and undo it with `expm1`.
- A **residual** is what the model left over. Any pattern in the residuals is something it has not learnt yet.
- **Basis functions**: squares, products, logarithms, splines or sines as extra columns let the "linear" model bend. It stays linear in the weights.
- **Residual analysis**: plot them against the prediction and each feature. A curve asks for another feature, a funnel for a log target, single giants for a look at the data.
- **Regularization**: with many or related columns, use ridge, or the weights become huge and cancel each other.
- **Interpretation**: a weight is the change in $y$ per unit of that feature *with the others fixed*. Related features share their effect at random, and none of it shows causes.

```python
import numpy as np
from sklearn.compose import TransformedTargetRegressor
from sklearn.datasets import make_regression
from sklearn.linear_model import Ridge
from sklearn.metrics import mean_squared_log_error
from sklearn.model_selection import train_test_split

X, y = make_regression(1000, 10, noise=20, random_state=0)
y = np.exp(y / 100)  # fares: many small ones, a few huge ones
Xa, Xb, ya, yb = train_test_split(X, y, random_state=0)
plain = Ridge().fit(Xa, ya)
logged = TransformedTargetRegressor(Ridge(), func=np.log1p, inverse_func=np.expm1).fit(Xa, ya)
for name, model in [("plain", plain), ("on the log", logged)]:
    print(name, round(mean_squared_log_error(yb, model.predict(Xb).clip(0)) ** 0.5, 3))
```

**Watch out.** Train for the metric you are scored on, or for something close to it. A model fitted to squared error on the raw scale only cares about the largest values.

More: [Linear models](https://scikit-learn.org/stable/modules/linear_model.html)

## Logistic regression
A linear score turned into a probability: $P(y = 1 \mid x) = \sigma(w^\top x + b)$. The score is the **log-odds**, $\log \frac{p}{1 - p}$.

- **Reading it**: one unit more of a feature multiplies the odds by $e^{w}$, with everything else the same. Compare weights only after scaling.
- **Training** minimizes the cross-entropy, which is maximum likelihood. The problem is convex: there is one best answer.
- **More than two classes**: one score per class and a softmax (*multinomial*), or one model per class against the rest.
- **Threshold**: 0.5 is right only when both mistakes cost the same. Choose it on validation data for your metric.
- **Calibration**: its probabilities are usually honest, because that is what the loss asks for. Strong regularization pulls them towards the middle.

```python
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import log_loss

rng = np.random.default_rng(0)
hours = rng.uniform(0, 10, 2000)
passed = rng.random(2000) < 1 / (1 + np.exp(-(0.8 * hours - 4)))  # the truth: 0.8 per hour
model = LogisticRegression(C=100).fit(hours[:, None], passed)
w, b = model.coef_[0, 0], model.intercept_[0]
print(f"one hour more multiplies the odds by {np.exp(w):.2f} (truth {np.exp(0.8):.2f}); even chance at {-b / w:.2f} hours")
p = model.predict_proba(hours[:, None])[:, 1]
sure = (p > 0.7) & (p < 0.9)
print(f"log loss {log_loss(passed, p):.3f}; predicted {p[sure].mean():.2f}, happened {passed[sure].mean():.2f}")
```

**Watch out.** If a line separates the classes perfectly, the weights grow without end. Keep some regularization (`C` not too large).

More: [Logistic regression](https://scikit-learn.org/stable/modules/linear_model.html#logistic-regression)

## Regularization
Anything that keeps a model from learning the noise.

- **Penalties**: L2 shrinks all weights, L1 sets some to zero, elastic net does both.
- **Limits**: tree depth, leaves with enough rows, fewer features, a smaller network.
- **Noise**: dropout, augmentation, mixing examples, label smoothing.
- **Early stopping**: stop when the validation loss has not improved for a while, and keep the best state.
- **More data** beats all of them.
- **L1** gives **sparsity**: a model that uses few features. **Weight decay** is the name of L2 in networks.
- **Model capacity** is how much a model could learn by heart. Regularization lowers it without changing the model: more bias, less variance, which is the **bias-variance trade-off** in one knob.

```python
import numpy as np
from sklearn.linear_model import RidgeCV, LinearRegression
from sklearn.model_selection import cross_val_score

rng = np.random.default_rng(0)
X = rng.normal(size=(80, 60))  # 60 features for 80 rows
y = X[:, :5] @ [3, -2, 1, 1, 2] + rng.normal(0, 2, 80)
for name, model in [("no penalty", LinearRegression()), ("ridge", RidgeCV(np.logspace(-2, 4, 13)))]:
    print(name, cross_val_score(model, X, y, cv=5).mean().round(2))
```

**Watch out.** Look at training and validation loss together. If both are bad, the model is too weak and regularization makes it worse.

More: [Ridge and lasso](https://scikit-learn.org/stable/modules/linear_model.html), [Early stopping in PyTorch Lightning](https://lightning.ai/docs/pytorch/stable/common/early_stopping.html)

## K-nearest neighbors
**Nearest neighbours**: find the $k$ training rows closest to the new one and average their targets. There is no training, and all the work happens when predicting.

- Small $k$ follows every wiggle, large $k$ smooths. Weigh by closeness (`weights="distance"`).
- **Scale the features**, or the one with the largest numbers decides alone.
- Choose the distance for the data: Euclidean for measurements, cosine for text and embeddings, Hamming for categories, haversine for places on a map.
- In many dimensions all points are about equally far away. Reduce the dimensions first.
- **Scaling** and **neighborhood size** are the only two settings that matter much; choose $k$ by cross-validation. **Distance measures** come next.
- **Classification** takes a vote, **regression** an average. Neither can go beyond what it has seen.
- **Computational trade-offs**: trees help in a few dimensions; for many rows of embeddings use matrix products in batches, or an approximate index.

```python
import numpy as np
from sklearn.neighbors import BallTree

# Nearest stops for people somewhere in Quezon City. Latitude and longitude in degrees.
rng = np.random.default_rng(0)
stops = np.c_[rng.uniform(14.60, 14.70, 5000), rng.uniform(121.00, 121.10, 5000)]
people = np.array([[14.6537, 121.0685], [14.6190, 121.0512]])
tree = BallTree(np.radians(stops), metric="haversine")
far, which = tree.query(np.radians(people), k=3)
print((far * 6_371_000).round(), "metres")
```

**Watch out.** Predicting is slow for large training sets: each question compares with all of them. Trees (`KDTree`, `BallTree`) help up to about 20 dimensions.

More: [Nearest neighbours](https://scikit-learn.org/stable/modules/neighbors.html)

## Decision trees
A tree asks one question about one feature at a time and gives the average, or the most frequent class, of the training rows in the leaf where it ends.

- **Splitting**: take the question that makes the two sides purest. For classes that is **Gini** $1 - \sum p_k^2$ or **entropy**, for numbers the variance.
- **Depth control**: a full tree learns every row by heart. Limit the depth, the rows per leaf or the number of leaves.
- **Pruning** grows the tree first and cuts back branches that gain less than a price `ccp_alpha` per leaf.
- **Missing values**: scikit-learn, LightGBM and XGBoost learn for each split which side they belong to.
- **Interpretability**: a tree of depth three can be printed and argued about. But it is **unstable**: a few other rows, and another tree comes out. Averaging many cures that.

```python
from sklearn.datasets import load_breast_cancer
from sklearn.model_selection import cross_val_score
from sklearn.tree import DecisionTreeClassifier, export_text

data = load_breast_cancer()
for name, limits in {"no limit": {}, "depth 3": {"max_depth": 3}, "pruned": {"ccp_alpha": 0.01}}.items():
    tree = DecisionTreeClassifier(random_state=0, **limits)
    score = cross_val_score(tree, data.data, data.target, cv=10).mean()
    print(f"{name:9} {score:.3f} with {tree.fit(data.data, data.target).get_n_leaves()} leaves")
print(export_text(DecisionTreeClassifier(max_depth=2, random_state=0).fit(data.data, data.target), feature_names=list(data.feature_names)))
```

**Watch out.** Splits are greedy and go along one feature at a time. A slanted boundary takes many steps: give the tree the sum, difference or ratio as a feature.

More: [Decision trees](https://scikit-learn.org/stable/modules/tree.html)

## Ensembles
A tree asks yes-or-no questions about single features and predicts the average in each leaf. One tree is easy to read and unstable; many are the strongest models for tables.

- **Bagging** (random forests) averages deep trees grown on random samples. It lowers the variance and is hard to break.
- **Boosting** (XGBoost, LightGBM, CatBoost) adds shallow trees that each correct what is left. It is usually more accurate, and needs a learning rate and early stopping.
- They handle missing values and don't care about scale. CatBoost and LightGBM take categories directly.
- **Trees can't extrapolate**: a prediction never leaves the range of the training targets.
- Average models of different kinds. Their errors differ, so part of them cancels.
- **Gradient boosting** fits each new tree to the gradient of the loss, so any smooth loss will do.
- **Stacking** trains a simple model on the out-of-fold predictions of several others. **Voting** or averaging does nearly as well and can't overfit.
- **When ensembles improve robustness**: if the members are about equally good and make different mistakes. Five copies of one model with other seeds lower the noise only.

```python
import lightgbm as lgb
import numpy as np
from sklearn.datasets import make_friedman1
from sklearn.metrics import root_mean_squared_error
from sklearn.model_selection import train_test_split

X, y = make_friedman1(5000, noise=1.0, random_state=0)
Xa, Xb, ya, yb = train_test_split(X, y, random_state=0)
model = lgb.LGBMRegressor(n_estimators=5000, learning_rate=0.05, num_leaves=15, subsample=0.8,
                          subsample_freq=1, colsample_bytree=0.8, random_state=0, verbose=-1)
model.fit(Xa, ya, eval_X=Xb, eval_y=yb, callbacks=[lgb.early_stopping(100, verbose=False)])
print("trees", model.best_iteration_, "RMSE", round(root_mean_squared_error(yb, model.predict(Xb)), 3))
print("importance", model.feature_importances_)
```

**Watch out.** Built-in importances favour features with many different values. `permutation_importance` on validation rows is fairer.

More: [LightGBM parameters](https://lightgbm.readthedocs.io/en/stable/Parameters-Tuning.html), [XGBoost](https://xgboost.readthedocs.io/en/stable/), [CatBoost](https://catboost.ai/docs/)

## Support vector machines and kernels
A **support vector machine** separates two classes with the widest possible street. Only the points at its edge, the support vectors, matter.

- $C$ says how much a point on the wrong side costs. Small: a wide street and more mistakes. Large: a narrow one and more overfitting.
- A **kernel** is a similarity that replaces the dot product, so the boundary becomes curved without computing new features. RBF, $\exp(-\gamma \lVert a - b \rVert^2)$, is the usual one.
- Tune $C$ and $\gamma$ together, on a log scale, after scaling the features.
- The time grows with the square of the rows or worse. Above about 20,000 rows use `LinearSVC` or a kernel approximation.
- **Margins**: the width of the street is $2 / \lVert w \rVert$. **Soft-margin SVMs** allow points inside it at a price, the hinge loss $\max(0, 1 - y f(x))$.
- **Kernel functions**: linear for many features such as words, RBF for few, polynomial for products of features.
- **Scaling considerations** are two: scale the features, and mind how the time scales with the rows.

```python
from sklearn.datasets import make_moons
from sklearn.kernel_approximation import Nystroem
from sklearn.linear_model import SGDClassifier
from sklearn.model_selection import cross_val_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

X, y = make_moons(2000, noise=0.25, random_state=0)
for name, model in [
    ("linear", SVC(kernel="linear")),
    ("RBF", SVC(C=1, gamma=1)),
    ("RBF, approximated", make_pipeline(Nystroem(gamma=1, n_components=100, random_state=0), SGDClassifier(random_state=0))),
]:
    print(name, cross_val_score(make_pipeline(StandardScaler(), model), X, y, cv=5).mean().round(3))
```

**Watch out.** The output of an SVM is a distance, not a probability. Wrap it in `CalibratedClassifierCV` when you need one.

More: [Support vector machines](https://scikit-learn.org/stable/modules/svm.html), [Kernel approximation](https://scikit-learn.org/stable/modules/kernel_approximation.html)

## Probabilistic classifiers
Model how each class looks and turn it around with Bayes' rule: $P(c \mid x) \propto P(c)\, P(x \mid c)$.

- **Naive Bayes** treats features as independent within a class. That is wrong and works anyway, above all for word counts and little data.
- **LDA** gives each class a normal distribution with a shared covariance: the boundary is linear. **QDA** gives each its own: the boundary is curved.
- **Logistic regression** models $P(c \mid x)$ directly and needs no such assumption.
- With dependent features, naive Bayes counts the same evidence twice and becomes far too sure.
- LDA is short for linear, QDA for **quadratic discriminant analysis**. QDA needs many more rows, since it estimates a covariance for each class.
- **Posterior probabilities** $P(c \mid x)$ change with the class frequencies $P(c)$. If the test has other frequencies, change the prior and keep the rest.

```python
import numpy as np
from sklearn.calibration import CalibratedClassifierCV
from sklearn.datasets import make_classification
from sklearn.metrics import log_loss
from sklearn.model_selection import train_test_split
from sklearn.naive_bayes import GaussianNB

X, y = make_classification(6000, 20, n_informative=4, n_redundant=12, random_state=0)
Xa, Xb, ya, yb = train_test_split(X, y, random_state=0)
plain = GaussianNB().fit(Xa, ya)
steady = CalibratedClassifierCV(GaussianNB(), method="isotonic", cv=5).fit(Xa, ya)
for name, m in [("naive Bayes", plain), ("calibrated", steady)]:
    print(name, "accuracy", round(m.score(Xb, yb), 3), "log loss", round(log_loss(yb, m.predict_proba(Xb)), 3))
```

**Watch out.** A word never seen with a class would make its probability zero. The smoothing parameter `alpha` is there for that.

More: [Naive Bayes](https://scikit-learn.org/stable/modules/naive_bayes.html), [LDA and QDA](https://scikit-learn.org/stable/modules/lda_qda.html)

## Model evaluation
A metric turns "good" into a number, and each one forgives something else.

| Task | Metric | Remember |
|---|---|---|
| classes | accuracy | useless when one class is rare |
| | precision, recall | of those flagged, how many are right; of the real ones, how many were found |
| | F1 | $2PR/(P + R)$: high only if both are |
| probabilities | log loss | punishes being sure and wrong |
| order | ROC-AUC | the chance that a positive ranks above a negative |
| | PR-AUC (average precision) | for rare positives; chance level is their share |
| ranked lists | nDCG, MAP, recall@k | the top counts most |
| numbers | RMSE, MAE, $R^2$ | large errors, typical errors, share explained |

- **Task-specific metrics**: IoU for regions, word error rate for speech, a cost in pesos. Write them as a function and give it to `make_scorer`.
- **The best constant** for RMSE is the mean, for MAE the median. Know what your metric rewards before you train.
- **Thresholds**: F1 and accuracy need one, AUC doesn't look at it.

```python
import numpy as np
from sklearn.metrics import accuracy_score, average_precision_score, f1_score, log_loss, roc_auc_score

rng = np.random.default_rng(0)
y = rng.random(20000) < 0.02  # 2% positives
score = 1 / (1 + np.exp(-(rng.normal(-4, 1.2, 20000) + 2.5 * y)))
for name, p in [("never", np.full(20000, 0.02)), ("model", score)]:
    flag = p > 0.2
    print(f"{name} accuracy {accuracy_score(y, flag):.3f} F1 {f1_score(y, flag):.2f} "
          f"ROC-AUC {roc_auc_score(y, p):.2f} PR-AUC {average_precision_score(y, p):.2f} log loss {log_loss(y, p):.3f}")
```

**Watch out.** ROC-AUC looks fine here while most alarms are false. With rare positives, look at precision too.

More: [Metrics](https://scikit-learn.org/stable/modules/model_evaluation.html)

## Class imbalance and cost-sensitive learning
With 1% positives, "never" is right 99% of the time and useless.

- Start with a metric that notices: average precision, F1, balanced accuracy, or the cost itself.
- **Move the threshold** first. It is free, and often all you need.
- **Weights** (`class_weight="balanced"`, `scale_pos_weight`) make rare rows count more.
- **Resampling** changes the data instead. Do it inside each fold, on training rows only.
- Weights and resampling both distort probabilities. Calibrate afterwards if you need them.
- **Focal-style objectives**, $-(1 - p)^\gamma \log p$, give easy examples less weight, so that the many easy negatives don't drown the rest. $\gamma = 2$ is usual.
- **Asymmetric error costs**: write down what a missed case and a false alarm cost, and choose the threshold with the lowest total on validation data.

```python
import numpy as np
from sklearn.datasets import make_classification
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import TunedThresholdClassifierCV, train_test_split

X, y = make_classification(20000, 10, weights=[0.97], class_sep=0.9, flip_y=0.01, random_state=0)
Xa, Xb, ya, yb = train_test_split(X, y, stratify=y, random_state=0)
plain = LogisticRegression().fit(Xa, ya)
tuned = TunedThresholdClassifierCV(LogisticRegression(), scoring="f1", cv=5).fit(Xa, ya)
print(f"at 0.50 F1 {f1_score(yb, plain.predict(Xb)):.3f}")
print(f"at {tuned.best_threshold_:.2f} F1 {f1_score(yb, tuned.predict(Xb)):.3f}")
```

**Watch out.** Synthetic examples made before the split put near copies of validation rows into training.

More: [Tuning the decision threshold](https://scikit-learn.org/stable/modules/classification_threshold.html)

## Clustering
Groups without labels. Every method has an opinion about what a group is.

| Method | A group is | Number of groups |
|---|---|---|
| k-means | a round blob around its mean | you say |
| Gaussian mixture | an ellipse, with soft membership | you say, BIC helps |
| Hierarchical | whatever is merged below a height | you cut the tree |
| DBSCAN, HDBSCAN | a dense region; the rest is noise | it finds them |

- Scale first. The distance is the whole method.
- Without labels, judge by the **silhouette** (close to its own group, far from the next) and by whether the groups are stable on half of the data. With labels, use the adjusted Rand index.
- **Spectral clustering** builds a graph of neighbours and cuts it where it is thin. It finds rings and moons, for up to some thousand rows.
- **Assumptions** decide the answer: k-means expects round groups of similar size, a mixture ellipses, a density method equal density. **Cluster validation** checks them afterwards.

```python
from sklearn.cluster import HDBSCAN, KMeans
from sklearn.datasets import make_moons
from sklearn.metrics import adjusted_rand_score, silhouette_score

X, truth = make_moons(1000, noise=0.06, random_state=0)
for name, model in [("k-means", KMeans(2, n_init=10, random_state=0)), ("HDBSCAN", HDBSCAN(min_cluster_size=25, copy=True))]:
    found = model.fit_predict(X)
    print(name, "agrees", round(adjusted_rand_score(truth, found), 2), "silhouette", round(silhouette_score(X, found), 2))
```

**Watch out.** k-means has the better silhouette here and the wrong answer: the score shares its opinion that groups are round. Plot the groups.

More: [Clustering](https://scikit-learn.org/stable/modules/clustering.html)

## Dimensionality reduction
Fewer columns that keep what matters: less noise, less time, and pictures of the data.

- **Selecting** keeps some of the features, which stay readable. **Transforming** makes new ones.
- **PCA** finds the directions with the most variance. Look at `explained_variance_ratio_` to choose how many. Scale first if the units differ.
- **Truncated SVD** does the same for sparse data such as word counts.
- **t-SNE** and similar maps keep neighbours together, for looking only. Distances between groups and their sizes mean nothing there.
- With labels, **LDA** finds the directions that separate the classes.
- **UMAP** is quicker than t-SNE and keeps a little more of the large structure. It isn't on the contest's list; `sklearn.manifold.TSNE` is.
- **Visualization** is what those two are for. **Limits of low-dimensional projections**: two dimensions can't hold all distances, so groups may appear or vanish with the settings. Never cluster on the picture.

```python
import numpy as np
from sklearn.datasets import load_digits
from sklearn.decomposition import PCA
from sklearn.model_selection import cross_val_score
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import make_pipeline

X, y = load_digits(return_X_y=True)
share = PCA().fit(X).explained_variance_ratio_.cumsum()
print("components for 90% of the variance:", int(np.searchsorted(share, 0.9)) + 1, "of", X.shape[1])
for k in (2, 10, 30):
    print(k, cross_val_score(make_pipeline(PCA(k, random_state=0), KNeighborsClassifier()), X, y, cv=5).mean().round(3))
```

**Watch out.** The direction with the most variance need not be the one that matters for the target. Fit PCA inside the pipeline, on training rows only.

More: [Decomposition](https://scikit-learn.org/stable/modules/decomposition.html), [Manifold learning](https://scikit-learn.org/stable/modules/manifold.html)

## Semi-supervised and weak supervision
Labels are few, data is plenty, or the labels come from rules and are sometimes wrong.

- **Pseudo-labels**: train, predict the unlabelled rows, keep the sure ones, train again. Two or three rounds are enough.
- **Label propagation** spreads labels to neighbours. It works when classes form clumps.
- **Consistency**: a prediction should not change when the input is augmented. That needs no label at all.
- **Weak labels**: combine several rough rules, weigh each by how often it agrees with a small hand-checked set, and trust the model over the rules where they disagree.
- **Noisy labels**: rows with a large out-of-fold loss are the first to look at.
- **Weak supervision** and **distant supervision** make labels from what is there already: a list of names, a hashtag, a database. They are many, cheap and partly wrong.

```python
import numpy as np
from sklearn.datasets import load_digits
from sklearn.model_selection import train_test_split
from sklearn.semi_supervised import LabelSpreading
from sklearn.svm import SVC

X, y = load_digits(return_X_y=True)
Xa, Xb, ya, yb = train_test_split(X, y, random_state=0)
few = np.random.default_rng(0).permutation(len(ya))[:60]
partly = np.full(len(ya), -1)  # -1: no label
partly[few] = ya[few]

alone = SVC(gamma=0.001).fit(Xa[few], ya[few])
spread = LabelSpreading(kernel="knn", n_neighbors=7).fit(Xa, partly)
print(f"60 labels alone {alone.score(Xb, yb):.3f}, spread over the other 1,287 rows {spread.score(Xb, yb):.3f}")
```

**Watch out.** Pseudo-labels repeat the model's own mistakes. Judge the result on real labels only.

More: [Semi-supervised learning](https://scikit-learn.org/stable/modules/semi_supervised.html)

## Anomaly and novelty detection
Learn what is normal and flag what is not. **Outlier** detection has odd rows in the training data already; **novelty** detection trains on clean data only.

- **Isolation forest**: odd points are cut off by few random splits. A good first try.
- **Local outlier factor** compares the density around a point with that around its neighbours, so it handles groups of different density.
- **Distance to normal**: Mahalanobis distance, distance to the k-th neighbour in an embedding, or the error of a model that reconstructs normal data.
- The model gives a score. The **threshold** is your decision: from validation data with a few known anomalies, or from the share of alarms you can afford.
- **One-class methods** (`OneClassSVM`) draw a border round the normal data. **Isolation-based methods** cut at random and count how soon a point stands alone. **Density-based methods** look for thin places.

```python
import numpy as np
from sklearn.ensemble import IsolationForest
from sklearn.metrics import average_precision_score
from sklearn.neighbors import LocalOutlierFactor

rng = np.random.default_rng(0)
normal = np.r_[rng.normal(0, 0.3, (500, 2)), rng.normal(6, 1.5, (500, 2))]  # one tight group, one loose
test = np.r_[rng.normal(0, 0.3, (200, 2)), rng.normal(6, 1.5, (200, 2)), rng.normal([0, 2.2], 0.2, (20, 2))]
odd = np.r_[np.zeros(400), np.ones(20)]
for name, model in [("isolation forest", IsolationForest(random_state=0)), ("local outlier factor", LocalOutlierFactor(20, novelty=True))]:
    print(name, round(average_precision_score(odd, -model.fit(normal).score_samples(test)), 2))
```

**Watch out.** Accuracy says nothing here. Use average precision, or the recall at the number of alarms you allow.

More: [Outlier detection](https://scikit-learn.org/stable/modules/outlier_detection.html)

## Domain shift and generalization
The test data come from somewhere else than the training data.

- **Covariate shift**: other inputs, the same rule. Weigh training rows by how much they look like test rows.
- **Label shift**: other class frequencies, the same look of each class. Correct the predicted probabilities by the ratio of the frequencies.
- **Concept shift**: the rule itself changed. Only new labels help.
- **Adversarial validation** finds a shift: train a classifier to tell training from test rows. An AUC near 0.5 means there is none; otherwise its most important features show where it is.
- **Invariance**: drop or normalize what differs between the domains and doesn't matter for the answer (a camera's tint, a hospital's scale), or augment it away.
- **Domain adaptation** uses unlabelled test-like data: recompute batch norm statistics, pseudo-label, or train features from which the domain can't be told.
- **Robust validation** holds out whole domains and reports the worst one beside the average.

```python
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.model_selection import cross_val_predict
from sklearn.metrics import roc_auc_score

rng = np.random.default_rng(0)
train, test = rng.normal(size=(2000, 5)), rng.normal(size=(1000, 5))
test[:, 2] += 0.8  # one sensor was replaced

X, is_test = np.r_[train, test], np.r_[np.zeros(2000), np.ones(1000)]
model = RandomForestClassifier(200, min_samples_leaf=20, random_state=0)
p = cross_val_predict(model, X, is_test, cv=5, method="predict_proba")[:, 1]
print(f"AUC {roc_auc_score(is_test, p):.2f}, importance", model.fit(X, is_test).feature_importances_.round(2))
weights = p[:2000] / (1 - p[:2000])  # for sample_weight: more for rows that look like the test
print("weights from", weights.min().round(2), "to", weights.max().round(2))
```

**Watch out.** Validate across domains: leave out one hospital, one city or the last month at a time. A shuffled split cannot show the problem.

More: [Multi-domain data in cross-validation](https://scikit-learn.org/stable/modules/cross_validation.html)
