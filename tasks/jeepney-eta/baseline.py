import numpy as np
import pandas as pd
from sklearn.linear_model import LinearRegression

FEATURES = ["distance_km"]


def train(train: pd.DataFrame) -> LinearRegression:
    return LinearRegression().fit(train[FEATURES], train["minutes"])


def predict(model: LinearRegression, X: pd.DataFrame) -> np.ndarray:
    return model.predict(X[FEATURES])
