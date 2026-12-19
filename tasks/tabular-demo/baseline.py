from sklearn.linear_model import LogisticRegression

FEATURES = [f"x{i}" for i in range(1, 7)]


def train(train):
    return LogisticRegression().fit(train[FEATURES], train["target"])


def predict(model, X):
    return model.predict(X[FEATURES])
