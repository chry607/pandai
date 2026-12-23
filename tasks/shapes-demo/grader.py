"""Judge for shapes-demo. Public: it ships in the kit."""
from pathlib import Path

import numpy as np
from sklearn.metrics import f1_score


def load_inputs(inputs_dirs, public_dir):
    with np.load(Path(public_dir) / "train.npz") as z:
        train = z["images"], z["labels"]
    return {"train": train, "splits": {s: np.load(Path(d) / "images.npy") for s, d in inputs_dirs.items()}}


def run(solution, inputs):
    images, labels = inputs["train"]
    model = solution.train(images.copy(), labels.copy())
    return {s: np.asarray(solution.predict(model, x.copy())) for s, x in inputs["splits"].items()}


def validate(outputs):
    outputs = np.asarray(outputs)
    if outputs.ndim != 1:
        raise ValueError(f"predict() must return a 1-D array, got shape {outputs.shape}")
    if not np.isin(outputs, range(5)).all():
        raise ValueError("predictions must be 0, 1, 2, 3 or 4")


def score(outputs, labels_dir):
    y = np.load(Path(labels_dir) / "labels.npy")
    outputs = np.asarray(outputs)
    if len(outputs) != len(y):
        raise ValueError(f"expected {len(y)} predictions, got {len(outputs)}")
    return float(f1_score(y, outputs, average="macro"))
