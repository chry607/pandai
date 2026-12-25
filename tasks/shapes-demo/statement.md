# Shapes in the noise

Each picture is 32 × 32 pixels, one grey channel, and shows one shape at a random place, size and
angle, brighter or darker than its noisy ground. Name the shape.

| label | shape |
|---|---|
| 0 | disc |
| 1 | ring |
| 2 | square |
| 3 | triangle |
| 4 | cross |

## Your job

1. `train` gets 6,000 pictures and their labels.
2. `predict` gets new pictures.
3. Return the label of each, 0 to 4, in the same order.

## An example

![Two training pictures of each shape](data/public/example.png)

Two training pictures of each shape, with the label above. For the upper row, the right thing to return would be `np.array([0, 1, 2, 3, 4])`.

## What your functions get

Write `solution.ipynb`. After its code cells have run, two functions must exist:

```python
def train(images: np.ndarray, labels: np.ndarray) -> Any: ...        # return any model object

def predict(model: Any, images: np.ndarray) -> np.ndarray: ...       # a label for each picture
```

| | Type | What is in it |
|---|---|---|
| `images` in `train` | `np.ndarray` | (6000, 32, 32) uint8: 6,000 pictures of 32 rows and 32 columns, 0 black to 255 white |
| `labels` | `np.ndarray` | (6000,) int64, 0 to 4 |
| `images` in `predict` | `np.ndarray` | (m, 32, 32) uint8; `m` differs from test to test |

The judge reads the files, runs every code cell from top to bottom, then calls `train` once and `predict` once per
test. Lines starting with `%` or `!` are skipped. Work done in the cells counts towards the time limit.

## Scoring

Macro F1 (higher is better): the F1 score of each class, averaged with equal weight.

$$
F_1 = \frac{1}{5}\sum_{c=0}^{4} \frac{2\,P_c R_c}{P_c + R_c}
$$

Output that is not a 1-D array of labels 0 to 4, one per picture, is a presentation error (PE).

## Limits

One T4 GPU, 10 minutes for the whole run, Python 3.13 with the contest packages (`torch` included),
no internet, submission ≤ 10 MB. Use `fp16`, not `bf16`: the T4 has no `bf16`.

## Files

`data/public/train.npz` (6000 pictures: `images`, `labels`) and `data/public/dev/` (500 pictures with
labels) for local testing. Hidden splits: prevalidation (100), validation (1500), test (1500).

## Try it

```bash
pandai test      # runs your file on the public tests
pandai submit    # sends it in
```
