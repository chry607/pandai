import pandas as pd


def train(train: pd.DataFrame):
    """train has columns id, x1..x6 and target (0 or 1). Return any model object."""
    raise NotImplementedError


def predict(model, X: pd.DataFrame):
    """X has columns id, x1..x6. Return a 1-D array of 0/1, one per row, in row order."""
    raise NotImplementedError
