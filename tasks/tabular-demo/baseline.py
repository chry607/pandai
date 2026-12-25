import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression

FEATURES = [f"x{i}" for i in range(1, 7)]


def train(train: pd.DataFrame) -> LogisticRegression:
    return LogisticRegression().fit(train[FEATURES], train["target"])


def predict(model: LogisticRegression, X: pd.DataFrame) -> np.ndarray:
    return model.predict(X[FEATURES])
