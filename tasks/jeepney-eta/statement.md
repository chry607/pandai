# Jeepney trip times

A dispatcher wants to tell passengers how long a ride will take. Predict the trip time in
**minutes** from what is known when the jeepney leaves.

## Your job

1. `train` gets 4,000 rides with the time each one took, in the column `minutes`.
2. `predict` gets new rides without `minutes`.
3. Return the minutes of each ride, in the same order.

## An example

![Distance and minutes of all training rides](data/public/example.png)

Each dot is a training ride. Longer rides take longer, but rides of the same length differ a lot: that is what the other columns are for.

| id | distance_km | hour | weekday | rain_mm | stops | minutes |
|---|---|---|---|---|---|---|
| 11-0 | 4.36 | 21 | 2 | 9.0 | 9 | 26.0 |
| 11-1 | 8.33 | 16 | 4 | 6.9 | 8 | 44.14 |

The first line is a ride of 4.36 km on a Wednesday, leaving at 21:00, with 9 mm of rain and 9 stops. It took 26 minutes.
For these two rides the right thing to return would be `np.array([26.0, 44.14])`.

## What your functions get

The judge reads the files and calls `train` once and `predict` once per test, with the data already loaded.

```python
def train(train: pd.DataFrame) -> Any: ...               # return any model object

def predict(model: Any, X: pd.DataFrame) -> np.ndarray: ...   # minutes for each ride
```

| Column | Type | What is in it |
|---|---|---|
| `id` | `str` | the ride's number, like `11-0` |
| `distance_km` | `float64` | length of the ride, 0.5 to 18 |
| `hour` | `int64` | hour of departure, 5 to 22 |
| `weekday` | `int64` | 0 is Monday, 6 is Sunday, 0 to 6 |
| `rain_mm` | `float64` | rain in the last hour, 0 to 43.2 |
| `stops` | `int64` | stops to pick up or drop off passengers, 0 to 36 |
| `minutes` | `float64` | **the answer**, only in `train`, 1.86 to 138.1 |

## Scoring

Root mean squared error in minutes, lower is better:

$$
\mathrm{RMSE} = \sqrt{\frac{1}{n}\sum_{i=1}^{n} (\hat{y}_i - y_i)^2}
$$

One mistake of 20 minutes costs more than two of 10. Output that is not a 1-D array of finite numbers with one value per row is a presentation error (PE).

## Limits

CPU, 15 minutes for the whole run, Python 3.13 with the contest packages, no internet,
submission ≤ 10 MB.

## Files

`data/public/train.csv` (4000 rides with their times) and `data/public/dev/` (500 rides with times)
for local testing. Hidden splits: prevalidation (100 rides), validation (1500), test (1500).

## Try it

```bash
pandai test      # runs your file on the public tests
pandai submit    # sends it in
```
