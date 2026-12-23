"""Judge for jeepney-eta. Public: it ships in the kit."""
from pathlib import Path

import numpy as np
import pandas as pd


def load_inputs(inputs_dirs, public_dir):
    return {"train": pd.read_csv(Path(public_dir) / "train.csv"),
            "splits": {s: pd.read_csv(Path(d) / "X.csv") for s, d in inputs_dirs.items()}}


def run(solution, inputs):
    model = solution.train(inputs["train"].copy())
    return {s: np.asarray(solution.predict(model, X.copy()), dtype=float) for s, X in inputs["splits"].items()}


def validate(outputs):
    outputs = np.asarray(outputs)
    if outputs.ndim != 1:
        raise ValueError(f"predict() must return a 1-D array, got shape {outputs.shape}")
    if not np.isfinite(outputs.astype(float)).all():
        raise ValueError("predictions must be finite numbers")


def score(outputs, labels_dir):
    y = pd.read_csv(Path(labels_dir) / "y.csv")["minutes"].to_numpy()
    outputs = np.asarray(outputs, dtype=float)
    if len(outputs) != len(y):
        raise ValueError(f"expected {len(y)} predictions, got {len(outputs)}")
    return float(np.sqrt(((outputs - y) ** 2).mean()))
