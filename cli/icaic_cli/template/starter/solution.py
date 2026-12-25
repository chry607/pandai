from typing import Any

import numpy as np
import pandas as pd


def train(train: pd.DataFrame) -> Any:
    """train has columns id, x1..x6 and target (0 or 1). Return any model object."""
    return None


def predict(model: Any, X: pd.DataFrame) -> np.ndarray:
    """X has columns id, x1..x6. Return a 1-D array of 0/1, one per row, in row order."""
    # This runs, but it ignores the data: 0 points on the hidden tests. Replace it.
    return np.zeros(len(X), int)
