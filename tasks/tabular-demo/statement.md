# Tabular demo

Predict a binary `target` (0 or 1) from six numeric features `x1`…`x6`.

## Interface

Write `solution.py` with two functions:

```python
def train(train: pd.DataFrame):          # columns: id, x1..x6, target
    ...                                  # return any model object

def predict(model, X: pd.DataFrame):     # columns: id, x1..x6
    ...                                  # return a 1-D array of 0/1, one per row, in order
```

`train` is called once; `predict` is called once per split.

## Metric

Accuracy (higher is better). Output that isn't a 1-D array of 0/1 with one value per row is
a presentation error (PE).

## Limits

CPU, 15 minutes for the whole run, Python 3.13 with the contest packages, no internet,
submission ≤ 10 MB.

## Data

`data/public/train.csv` (3000 rows, labelled) and `data/public/dev/` (500 rows with labels)
for local testing. Hidden splits: prevalidation (100 rows), validation (2000), test (2000).

## Local testing

```bash
python check.py
```
