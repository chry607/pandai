import pandas as pd


def train(train: pd.DataFrame):
    """train has columns id, distance_km, hour, weekday, rain_mm, stops and minutes. Return any model object."""
    raise NotImplementedError


def predict(model, X: pd.DataFrame):
    """X has the same columns without minutes. Return a 1-D array of minutes, one per row, in row order."""
    raise NotImplementedError
