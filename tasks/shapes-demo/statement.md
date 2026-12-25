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

## Interface

Write `solution.ipynb`. After its code cells have run, two functions must exist:

```python
def train(images, labels):       # (n, 32, 32) uint8, (n,) int64
    ...                          # return any model object

def predict(model, images):      # (m, 32, 32) uint8
    ...                          # return m labels, 0 to 4, in order
```

The judge runs every code cell from top to bottom, then calls `train` once and `predict` once per
split. Lines starting with `%` or `!` are skipped. Work done in the cells counts towards the time limit.

## Metric

Macro F1 (higher is better): the F1 score of each class, averaged with equal weight.

$$
F_1 = \frac{1}{5}\sum_{c=0}^{4} \frac{2\,P_c R_c}{P_c + R_c}
$$

Output that is not a 1-D array of labels 0 to 4, one per picture, is a presentation error (PE).

## Limits

One T4 GPU, 10 minutes for the whole run, Python 3.13 with the contest packages (`torch` included),
no internet, submission ≤ 10 MB. Use `fp16`, not `bf16`: the T4 has no `bf16`.

## Data

`data/public/train.npz` (6000 pictures: `images`, `labels`) and `data/public/dev/` (500 pictures with
labels) for local testing. Hidden splits: prevalidation (100), validation (1500), test (1500).
