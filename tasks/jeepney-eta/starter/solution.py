from typing import Any

import numpy as np
import pandas as pd


def train(train: pd.DataFrame) -> Any:
    """train has columns id, distance_km, hour, weekday, rain_mm, stops and minutes. Return any model object."""
    return None


def predict(model: Any, X: pd.DataFrame) -> np.ndarray:
    """X has the same columns without minutes. Return a 1-D array of minutes, one per row, in row order."""
    # This runs, but it ignores the data: 0 points on the hidden tests. Replace it.
    return np.zeros(len(X))
