from sklearn.ensemble import HistGradientBoostingRegressor

FEATURES = ["distance_km", "hour", "weekday", "rain_mm", "stops"]


def train(train):
    return HistGradientBoostingRegressor(max_iter=300, learning_rate=0.06, max_leaf_nodes=15, l2_regularization=1.0,
                                         random_state=0).fit(train[FEATURES], train["minutes"])


def predict(model, X):
    return model.predict(X[FEATURES])
