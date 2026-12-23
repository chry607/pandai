# Jeepney trip times

A dispatcher wants to tell passengers how long a ride will take. Predict the trip time in
**minutes** from what is known when the jeepney leaves.

| column | meaning |
|---|---|
| `distance_km` | length of the ride |
| `hour` | hour of departure, 5 to 22 |
| `weekday` | 0 is Monday, 6 is Sunday |
| `rain_mm` | rain in the last hour |
| `stops` | stops to pick up or drop off passengers |

## Interface

Write `solution.py` with two functions:

```python
def train(train: pd.DataFrame):          # columns: id, the five above, minutes
    ...                                  # return any model object

def predict(model, X: pd.DataFrame):     # columns: id and the five above
    ...                                  # return a 1-D array of minutes, one per row, in order
```

`train` is called once; `predict` is called once per split.

## Metric

Root mean squared error in minutes, lower is better:

$$
\mathrm{RMSE} = \sqrt{\frac{1}{n}\sum_{i=1}^{n} (\hat{y}_i - y_i)^2}
$$

Output that is not a 1-D array of finite numbers with one value per row is a presentation error (PE).

## Limits

CPU, 15 minutes for the whole run, Python 3.13 with the contest packages, no internet,
submission ≤ 10 MB.

## Data

`data/public/train.csv` (4000 rides with their times) and `data/public/dev/` (500 rides with times)
for local testing. Hidden splits: prevalidation (100 rides), validation (1500), test (1500).
