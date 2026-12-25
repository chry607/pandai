# Tabular demo

Predict a binary `target` (0 or 1) from six numeric features `x1`…`x6`.

## Your job

1. `train` gets 3,000 rows with the right answer in the column `target`.
2. `predict` gets new rows without `target`.
3. Return 0 or 1 for each row, in the same order.

## An example

Two rows of the training table. The last column is the answer:

| id | x1 | x2 | x3 | x4 | x5 | x6 | target |
|---|---|---|---|---|---|---|---|
| 1-0 | 0.34558 | 0.82162 | 0.33044 | -1.30316 | 0.90536 | 0.44637 | 1 |
| 1-2 | -0.73645 | -0.16291 | -0.48212 | 0.59885 | 0.03972 | -0.29246 | 0 |

In `predict` you get such rows without `target`. For these two, the right thing to return would be `np.array([1, 0])`.

## What your functions get

The judge reads the files and calls `train` once and `predict` once per test, with the data already loaded.

```python
def train(train: pd.DataFrame) -> Any: ...               # return any model object

def predict(model: Any, X: pd.DataFrame) -> np.ndarray: ...   # 0 or 1 for each row
```

| Column | Type | What is in it |
|---|---|---|
| `id` | `str` | the row's number, like `1-0` |
| `x1` | `float64` | a number, -3.581 to 3.934 |
| `x2` | `float64` | a number, -3.248 to 3.48 |
| `x3` | `float64` | a number, -3.664 to 3.752 |
| `x4` | `float64` | a number, -2.914 to 3.515 |
| `x5` | `float64` | a number, -3.838 to 3.932 |
| `x6` | `float64` | a number, -3.437 to 3.58 |
| `target` | `int64` | **the answer**, only in `train`, 0 to 1 |

## Scoring

**Accuracy**, higher is better: the share of rows you get right. Output that isn't a 1-D array of 0/1 with one value per row is
a presentation error (PE).

## Limits

CPU, 15 minutes for the whole run, Python 3.13 with the contest packages, no internet,
submission ≤ 10 MB.

## Files

`data/public/train.csv` (3000 rows, labelled) and `data/public/dev/` (500 rows with labels)
for local testing. Hidden splits: prevalidation (100 rows), validation (2000), test (2000).

## Try it

```bash
pandai test      # runs your file on the public tests
pandai submit    # sends it in
```
