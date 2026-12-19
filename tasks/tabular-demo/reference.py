from sklearn.ensemble import HistGradientBoostingClassifier

FEATURES = [f"x{i}" for i in range(1, 7)]


def train(train):
    return HistGradientBoostingClassifier(max_iter=400, learning_rate=0.05, random_state=0).fit(
        train[FEATURES], train["target"])


def predict(model, X):
    return model.predict(X[FEATURES])
