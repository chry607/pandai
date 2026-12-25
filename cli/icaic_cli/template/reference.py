import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier

FEATURES = [f"x{i}" for i in range(1, 7)]


def train(train: pd.DataFrame) -> HistGradientBoostingClassifier:
    return HistGradientBoostingClassifier(max_iter=400, learning_rate=0.05, random_state=0).fit(
        train[FEATURES], train["target"])


def predict(model: HistGradientBoostingClassifier, X: pd.DataFrame) -> np.ndarray:
    return model.predict(X[FEATURES])
