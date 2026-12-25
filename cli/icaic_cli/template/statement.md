# TODO title

TODO: two or three sentences: what is this about, and why would anybody want to know?

## Your job
1. `train` gets TODO: how many examples, and what the right answer looks like.
2. `predict` gets new ones without the answer.
3. Return TODO: one what per row?

## An example
TODO: one real example from the **public** data with its right answer, and why that is the answer.
A picture or a GIF helps: save it as `data/public/example.png` and show it like this:

    ![What the picture shows](data/public/example.png)

## What your functions get
```python
def train(train: pd.DataFrame) -> Any: ...
def predict(model: Any, X: pd.DataFrame) -> np.ndarray: ...
```

| | Type | What is in it |
|---|---|---|
| `train` | `pd.DataFrame` | TODO rows |
| `train["x1"]` | `float64` | TODO: what it means, from where to where |
| `train["target"]` | `int64` | the answer, 0 or 1; not in `X` |

## What you return
TODO: type and shape, with a small sample such as `np.array([1, 0, 0])`.

## Scoring
**Accuracy**, higher is better. TODO: how it is worked out, in one sentence.

## Limits
15 minutes for the whole run, no internet, one file (`solution.py`) up to 10 MB.
