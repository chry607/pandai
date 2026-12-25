from sklearn.linear_model import LinearRegression

FEATURES = ["distance_km"]


def train(train):
    return LinearRegression().fit(train[FEATURES], train["minutes"])


def predict(model, X):
    return model.predict(X[FEATURES])
