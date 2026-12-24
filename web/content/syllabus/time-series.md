# Time-Series, Sequence, and Sensor Learning

Data in which order matters: demand by the hour, heartbeats, the movement of a wrist. Most mistakes here are the same one: using something from the future.

## Sampling and segmentation
Bring the signal into even, clean pieces before any model sees it.

- **Sampling rate**: you can only see frequencies below half of it. Filter before lowering the rate.
- **Synchronize** sensors onto one clock. Join by the last known value (`merge_asof`), never by the nearest one, which may lie in the future.
- **Windows**: long enough for one full event or period; overlap gives more examples. Label a window by its majority, or drop the mixed ones.
- **Filter** noise (Butterworth, median for spikes), take away drift (`detrend`), and mark outliers instead of deleting them.
- Compute means and deviations on the training part only, or on each window by itself.
- **Resampling** to another rate: `resample(...).mean()` to go down, interpolation or the last value to go up.
- **Event segmentation**: cut where something happens (a step, a beat, a pause) instead of every two seconds. **Variable-length sequences** are then padded with a mask, or described by features.

```python
import numpy as np
import pandas as pd
from scipy.signal import butter, sosfiltfilt

rate = 50  # samples a second
t = np.arange(0, 20, 1 / rate)
steps = np.sin(2 * np.pi * 1.8 * t)
signal = steps + 0.4 * np.random.default_rng(0).normal(size=t.size) + 0.1 * t  # noise and drift
clean = sosfiltfilt(butter(4, [0.5, 5], btype="band", fs=rate, output="sos"), signal)
print("error before", np.std(signal - steps).round(2), "after", np.std(clean - steps).round(2))

windows = np.lib.stride_tricks.sliding_window_view(clean, 2 * rate)[::rate]  # 2 seconds, half overlapping
print(windows.shape)

gps = pd.DataFrame({"at": [1.0, 3.0, 6.0], "speed": [0, 20, 35]})
door = pd.DataFrame({"at": [2.9, 6.5], "door": ["open", "shut"]})
print(pd.merge_asof(door, gps, on="at", tolerance=2.0).speed.tolist())  # the last value known then
```

**Watch out.** `filtfilt` runs forwards and backwards, so each value has seen the future. That is fine for labelling a recording, and a leak for forecasting: use `sosfilt` there.

More: [scipy.signal](https://docs.scipy.org/doc/scipy/reference/signal.html), [Time series in pandas](https://pandas.pydata.org/docs/user_guide/timeseries.html)

## Preprocessing
Remove what is not the signal, mark what is missing, and never let a value know about a later one.

- **Filtering**: low-pass against noise, high-pass against drift, a median filter against single spikes. **Detrending** subtracts a line or a slow mean.
- **Normalization**: per series or per window when only the shape matters, with the training part's mean and deviation when the level matters.
- **Missing data**: carry the last value forward, or interpolate short gaps if the later point is known at that time. Leave long gaps empty, with a mask as an extra channel.
- **Outliers**: compare with the median of the neighbourhood (*Hampel filter*); cut them off or mark them. Sometimes they are the event you look for.
- **Padding and masks** for unequal lengths, as with text.

```python
import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
t = np.arange(500)
x = pd.Series(np.sin(t / 20) + 0.004 * t + rng.normal(0, 0.1, 500))
x[[100, 300]] = 9.0            # spikes
x[200:206] = np.nan            # a short gap

past = x.rolling(25, min_periods=5)
middle = past.median()
spread = 1.4826 * (x - middle).abs().rolling(25, min_periods=5).median()
odd = (x - middle).abs() > 6 * spread
gap = x.isna()
clean = x.mask(odd).ffill(limit=10)
train = slice(0, 399)
z = (clean - clean[train].mean()) / clean[train].std()
print("spikes at", np.flatnonzero(odd).tolist(), "| filled", int(gap.sum()), "| still missing", int(z.isna().sum()))
print("largest value before and after", x.max().round(1), clean.max().round(1))
```

**Watch out.** `interpolate`, centred windows and `filtfilt` all use later values. For cleaning finished recordings that is fine; for forecasting it is a leak.

More: [scipy.signal](https://docs.scipy.org/doc/scipy/reference/signal.html), [Missing data in pandas](https://pandas.pydata.org/docs/user_guide/missing_data.html)

## Statistical and frequency-domain features
Describe each window with a few numbers and give them to boosted trees. It is quick, and often as good as a network.

- **Shape of the values**: mean, deviation, quantiles, skewness, number of crossings through the mean.
- **Dependence in time**: autocorrelation at a few lags; its first high peak is the period.
- **Frequency**: the strongest frequency, the energy in each band, the spectral entropy (one clear tone or noise?).
- **Between channels**: their correlation, and the length of the three axes together.
- **Moments** are the mean, variance, skewness and kurtosis; **extrema** the highest and lowest values and when they occur.
- **Fourier-based features** come from `rfft` or, less noisily, from Welch's method: the **dominant frequencies** and the energy around them.

```python
import numpy as np
from scipy.signal import welch
from scipy.stats import skew

def features(x, rate):
    f, power = welch(x - x.mean(), rate, nperseg=min(len(x), 256))
    share = power / power.sum()
    middle = x - x.mean()
    return {
        "std": x.std(), "skew": skew(x), "range": np.ptp(x),
        "crossings": int((np.diff(np.sign(middle)) != 0).sum()),
        "strongest Hz": f[power.argmax()],
        "0.5-3 Hz": share[(f >= 0.5) & (f < 3)].sum(),
        "entropy": -(share * np.log(share + 1e-12)).sum() / np.log(len(f)),
        "lag 1": np.corrcoef(x[:-1], x[1:])[0, 1],
    }

t, rng = np.arange(0, 5.12, 0.02), np.random.default_rng(0)
for name, x in [("walking", np.sin(2 * np.pi * 1.8 * t) + 0.2 * rng.normal(size=t.size)), ("noise", rng.normal(size=t.size))]:
    print(name, {k: round(float(v), 2) for k, v in features(x, 50).items()})
```

**Watch out.** The resolution in frequency is one over the window's length. Two seconds can't tell 1.8 Hz from 2.0 Hz.

More: [Welch's method](https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.welch.html)

## Classical forecasting
Take a series apart into level, trend, season and rest, and carry each on.

- **Baselines** first: the last value, and the value one season ago. Many published models lose to the second.
- **Exponential smoothing** (Holt-Winters): averages in which older values count less, one each for level, trend and season. Few parameters, hard to beat on short series.
- **ARIMA**: difference the series until it has no trend, then predict from past values (AR) and past errors (MA).
- **Check the residuals**: if they still depend on each other, there is something left to model.
- **Autoregression** is a linear regression on the series' own past, so ridge on lagged columns is one. **Moving averages** smooth, and the mean of the last weeks is a baseline too.
- **ARIMA-style intuition** in one line: make it stationary, then explain what is left by the recent values and the recent surprises.

statsmodels is not on the contest's list, so keep a small version of your own:

```python
import numpy as np
from scipy.optimize import minimize

def holt_winters(y, m, a, b, c, ahead=0):
    """Additive level, trend and season of length m. The one-step errors and the forecast."""
    level, trend, season = y[:m].mean(), (y[m:2 * m].mean() - y[:m].mean()) / m, list(y[:m] - y[:m].mean())
    errors = []
    for t in range(m, len(y)):
        errors.append(y[t] - (level + trend + season[t - m]))
        before = level
        level = a * (y[t] - season[t - m]) + (1 - a) * (level + trend)
        trend = b * (level - before) + (1 - b) * trend
        season.append(c * (y[t] - level) + (1 - c) * season[t - m])
    return np.array(errors), np.array([level + (h + 1) * trend + season[len(y) - m + h % m] for h in range(ahead)])

rng = np.random.default_rng(0)
t = np.arange(140)
riders = 200 + 0.8 * t + np.tile([40, 30, 25, 30, 50, -80, -95], 20) + rng.normal(0, 8, 140)
past, future = riders[:126], riders[126:]
fit = minimize(lambda p: (holt_winters(past, 7, *p)[0] ** 2).mean(), [0.3, 0.1, 0.1], bounds=[(0.01, 0.99)] * 3)
forecast = holt_winters(past, 7, *fit.x, ahead=14)[1]
print("last week again", np.abs(future - np.tile(past[-7:], 2)).mean().round(1), "Holt-Winters", np.abs(future - forecast).mean().round(1))
```

**Watch out.** Holidays, strikes and typhoons are no season. Mark them, or the model spreads them over all the weeks that follow.

More: [Forecasting: principles and practice](https://otexts.com/fpp3/)

## Neural sequence models
Networks that read a window of shape (time, channels). They pay off with many series or long recordings; on a single short series the classical methods win.

- **RNN, LSTM, GRU** carry a state from step to step. Good on streams, slow to train.
- **Temporal CNN**: one-dimensional convolutions, with *dilation* doubling from layer to layer, so that a few layers see hundreds of steps. For forecasting they must be *causal*: pad on the left only.
- **Transformers**: attention over steps, or better over **patches** of 8 to 16 steps, which are shorter to process and carry more meaning.
- **Sequence to one**: the last state or a mean gives a label or a number. **Sequence to sequence**: an output per step, or a decoder for the future.
- **Several channels**: feed them together, or each one through the same network by itself, which is often more robust.

```python
import torch
from torch import nn

class Causal(nn.Module):
    """A convolution that sees only the past."""
    def __init__(self, a, b, dilation):
        super().__init__()
        self.pad, self.conv = 2 * dilation, nn.Conv1d(a, b, 3, dilation=dilation)

    def forward(self, x):
        return self.conv(nn.functional.pad(x, (self.pad, 0))).relu()

torch.manual_seed(0)
net = nn.Sequential(*[Causal(2 if d == 1 else 16, 16, d) for d in (1, 2, 4, 8, 16)], nn.Conv1d(16, 1, 1))
x = torch.randn(256, 2, 80)
y = torch.zeros(256, 1, 80)
y[:, 0, 20:] = x[:, 0, :-20]  # the answer is channel 0, twenty steps ago
opt = torch.optim.AdamW(net.parameters(), 5e-3)
for step in range(200):
    loss = nn.functional.mse_loss(net(x)[..., 20:], y[..., 20:])
    opt.zero_grad()
    loss.backward()
    opt.step()
print("sees", 1 + 2 * (1 + 2 + 4 + 8 + 16), "steps; error", round(loss.item(), 3), "against 1 for guessing the mean")
```

**Watch out.** `Conv1d` wants (batch, channels, time), `GRU(batch_first=True)` and transformers want (batch, time, channels). The wrong order often runs without an error.

More: [Temporal convolutional networks](https://arxiv.org/abs/1803.01271), [PatchTST](https://arxiv.org/abs/2211.14730)

## Multi-step forecasting
Not only tomorrow, but the next two weeks.

- **Recursive**: predict one step, feed it back, repeat. One model; errors add up.
- **Direct**: one model per step ahead, or the step as a feature. No adding up; the steps don't know of each other.
- **Joint**: a model with all steps as outputs. Usual for networks.
- For trees, build lags and rolling means, and add what is known in advance: weekday, holiday, price.
- In training, a recursive network sees true values, in use its own. Feed it its own predictions some of the time (*scheduled sampling*).
- Many series at once: train one model on all of them, each divided by its own level.
- Recursive forecasting is **autoregressive prediction**: a **rollout** of the model on its own outputs. Training with the true values is **teacher forcing**, and the gap between the two is **exposure bias**.
- **Error accumulation** can be measured: plot the error against the step. **Horizon selection**: if the curve reaches that of the naive forecast at step 10, a model beyond step 10 is of no use.

```python
import lightgbm as lgb
import numpy as np
import pandas as pd

rng = np.random.default_rng(0)
days = pd.date_range("2025-01-01", periods=600)
y = 100 + 0.05 * np.arange(600) + 20 * np.isin(days.weekday, [4, 5]) + 10 * np.sin(np.arange(600) / 58) + rng.normal(0, 3, 600)

rows = []
for start in range(60, 600):  # stand at each day, look up to 14 days ahead
    for ahead in range(1, 15):
        if start + ahead < 600:
            past, target = y[:start + 1], start + ahead
            level = past[-7:].mean()  # trees can't follow a trend, so everything is a distance from the recent level
            rows.append((start, ahead, days[target].weekday(), level - past[-28:].mean(), y[target - 14] - level, y[target] - level))
data = pd.DataFrame(rows, columns=["start", "ahead", "weekday", "rising", "two_weeks_before", "y"])
use = ["ahead", "weekday", "rising", "two_weeks_before"]
known, test = data[data.start + data.ahead < 500], data[data.start >= 500]
model = lgb.LGBMRegressor(n_estimators=150, learning_rate=0.05, num_leaves=7, verbose=-1).fit(known[use], known.y)
error = (model.predict(test[use]) - test.y).abs()
print("two weeks before", (test.two_weeks_before - test.y).abs().mean().round(2), "direct model", error.mean().round(2))
print("by days ahead", error.groupby(test.ahead).mean().round(1).tolist())
```

**Watch out.** A lag of 7 days doesn't exist yet when you forecast day 10. Every feature must be known on the day you stand at, for the farthest step too.

More: [Forecasting: principles and practice](https://otexts.com/fpp3/)

## Temporal validation and metrics
Validate as you will be judged: train on the past, predict the future, move on, repeat.

- **Rolling origin**: several cut-off dates, each time only earlier data for training. Leave a **gap** as long as the features look back or the target looks ahead.
- With recordings of people or machines, keep each whole recording on one side.
- **Metrics**: MAE follows the median and RMSE punishes large errors. MAPE breaks near zero and favours low forecasts. **MASE** divides by the error of the naive forecast: below 1 is better than doing nothing.
- Report the error for each step ahead, and for the periods that matter.
- **Chronological splits** hold the last part out, **rolling evaluation** repeats that. **Event-based splits** keep each storm, trip or illness whole.
- **Scale-normalized metrics** (MASE, or errors divided by each series' deviation) make series of different size comparable.
- **Leakage control**: for every feature ask when its value was known.

```python
import numpy as np
from sklearn.model_selection import TimeSeriesSplit

y = 50 + 10 * np.sin(np.arange(200) * 2 * np.pi / 7) + np.random.default_rng(0).normal(0, 2, 200)

def mase(truth, guess, past, season=7):
    return np.abs(truth - guess).mean() / np.abs(past[season:] - past[:-season]).mean()

for train, test in TimeSeriesSplit(n_splits=4, test_size=14, gap=7).split(y):
    weekday_mean = np.array([y[train][train % 7 == d].mean() for d in range(7)])
    print(f"train to day {train[-1]}, test {test[0]} to {test[-1]}, MASE {mase(y[test], weekday_mean[test % 7], y[train]):.2f}")
```

**Watch out.** A shuffled split on overlapping windows puts nearly the same window on both sides. The score is then excellent and worthless.

More: [Cross-validation of time series](https://scikit-learn.org/stable/modules/cross_validation.html)

## Anomaly and change-point detection
A single odd value, or a new normal? The two need different methods.

- **Points**: compare with what was expected here (a forecast, the same hour last week) and measure the distance in robust units: the median and the median absolute deviation, which outliers don't move.
- **Context**: 30 °C is normal at noon and odd at midnight.
- **Shifts**: **CUSUM** adds up small deviations until they are too many. To find several changes after the fact, cut the series where the pieces fit best and charge a penalty for each cut.
- Score by **events**: was each one found, how late, and how many false alarms a day?
- **Contextual anomalies** are odd only for their time or place. Find them by **prediction errors** of a forecast, or by the **reconstruction** error of an autoencoder trained on normal windows.
- **Threshold selection**: take a high quantile of the scores on normal data, chosen by the false alarms you can bear.

```python
import numpy as np

rng = np.random.default_rng(0)
x = rng.normal(0, 1, 300)
x[100] += 8          # one odd value
x[200:] += 1.2       # a new level

middle = np.median(x[:80])
spread = 1.4826 * np.median(np.abs(x[:80] - middle))  # like a standard deviation, but steady
z = (x - middle) / spread
print("odd values at", np.flatnonzero(np.abs(z) > 5))

total = 0.0
for t, v in enumerate(np.clip(z, -3, 3)):  # one odd value must not look like a shift
    total = max(0.0, total + v - 0.5)
    if total > 8:
        print("the level changed; noticed at", t)
        break
```

**Watch out.** "Point adjustment", which counts a whole event as found when one point of it is, makes even random alarms look good.

More: [Outlier detection](https://scikit-learn.org/stable/modules/outlier_detection.html)

## Sequence similarity and alignment
Two walks at different speeds are the same walk. The Euclidean distance doesn't see that.

- **Dynamic time warping** lets time stretch: it finds the cheapest way to match two sequences point by point. A **band** (Sakoe-Chiba) limits the stretch and makes it quick.
- **Cross-correlation** finds a constant shift between two signals.
- **Edit distance** does the same for symbols, such as DNA or words.
- Normalize each sequence first, unless its level or size matters.
- One nearest neighbour with DTW is a strong baseline when there are few examples.
- **Learned similarity**: train an encoder so that two recordings of the same thing get close vectors. At question time that is a quick dot product, while DTW costs length × length for each pair.
- **Invariance to phase or speed**: compare the sizes of Fourier coefficients to ignore the phase, resample to one length to ignore the overall speed, use DTW when the speed changes on the way.

```python
import numpy as np

def dtw(a, b, band=20):
    D = np.full((len(a) + 1, len(b) + 1), np.inf)
    D[0, 0] = 0
    for i in range(1, len(a) + 1):
        for j in range(max(1, i - band), min(len(b), i + band) + 1):
            D[i, j] = (a[i - 1] - b[j - 1]) ** 2 + min(D[i - 1, j], D[i, j - 1], D[i - 1, j - 1])
    return D[-1, -1] ** 0.5

t = np.linspace(0, 1, 100)
walk, slower, other = np.sin(12 * t), np.sin(12 * t**1.2), np.sign(np.sin(12 * t)) * 0.7
print("Euclid", np.linalg.norm(walk - slower).round(2), np.linalg.norm(walk - other).round(2))
print("DTW   ", dtw(walk, slower).round(2), dtw(walk, other).round(2))

sound = np.random.default_rng(0).normal(size=300)
print("shift", np.correlate(np.roll(sound, 7), sound, "full").argmax() - 299)
```

**Watch out.** Without a band, DTW matches almost anything to anything. A tenth of the length is a good start.

More: [Cross-correlation in SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.correlate.html)

## Sensor and IMU learning
Accelerometers measure acceleration *and gravity*, gyroscopes the speed of turning. On three axes, in the device's own frame, which turns with the wrist.

- **Orientation**: the same movement looks different when the phone lies the other way round. Use the length $\sqrt{x^2 + y^2 + z^2}$, split off gravity with a low-pass filter below about 0.3 Hz, or turn the data by random angles in training.
- **Fusion**: a gyroscope is precise and drifts, an accelerometer is noisy and doesn't. A *complementary filter* takes the best of both; a Kalman filter does it properly.
- **Activity recognition**: windows of 2 to 5 seconds, features with boosted trees or a 1D convolutional network, and a majority vote over neighbouring windows.
- **Who is it?** For biometric verification learn an embedding, compare with the person's enrolled samples, and report the equal error rate.
- Split by **person**. The model must work for people it hasn't seen.
- **Accelerometer/gyroscope data** come as six channels. **Sensor fusion** joins them to the orientation of the device; the magnetometer adds north, near iron a wrong one.

```python
import numpy as np

rate, rng = 100, np.random.default_rng(0)
t = np.arange(0, 20, 1 / rate)
angle = 30 * np.sin(2 * np.pi * 0.2 * t)  # the true tilt, in degrees
gyro = np.gradient(angle, 1 / rate) + 2.0 + rng.normal(0, 1, t.size)  # a constant error of 2 degrees a second
tilt = np.radians(angle + rng.normal(0, 8, t.size))
acc = np.c_[np.sin(tilt), np.zeros(t.size), np.cos(tilt)]  # gravity, seen from the device

from_acc = np.degrees(np.arctan2(acc[:, 0], acc[:, 2]))
from_gyro = np.cumsum(gyro) / rate
both, estimate = [], from_acc[0]
for g, a in zip(gyro, from_acc):
    estimate = 0.98 * (estimate + g / rate) + 0.02 * a  # quick changes from the gyroscope, the long run from gravity
    both.append(estimate)
for name, e in [("accelerometer", from_acc), ("gyroscope", from_gyro), ("both", np.array(both))]:
    print(f"{name:14}", np.sqrt(((e - angle) ** 2).mean()).round(1), "degrees off")
```

**Watch out.** Check units and axes of every device: g or m/s², degrees or radians, left hand or right.

More: [Rotations in SciPy](https://docs.scipy.org/doc/scipy/reference/generated/scipy.spatial.transform.Rotation.html)

## Curriculum and long-horizon training
Predicting a hundred steps ahead is hard to learn from the start, because an error at step 3 spoils all that follows. Begin with what is easy and make it harder.

- **Grow the horizon**: train on 1 step, then 5, then 20, and move on when the validation error settles.
- **Grow the difficulty**: short or clean sequences first, then long or noisy ones.
- **Roll out in training**: feed the model its own predictions for a few steps and let the gradient flow through them, so that it learns to correct itself.
- **Forgetting**: after each stage measure the earlier ones again. If they get worse, keep mixing in old examples.
- **Stability**: clip gradients, lower the learning rate at each stage, and predict the *change* since the last step instead of the value.

```python
import torch
from torch import nn

def wave(n, steps):
    t = torch.rand(n, 1) * 6.28 + 0.3 * torch.arange(steps)
    return torch.stack([t.sin(), t.cos()], -1)

def rollout(net, x, steps):
    out = []
    for _ in range(steps):
        x = x + net(x)  # the change
        out.append(x)
    return torch.stack(out, 1)

def train(stages):
    torch.manual_seed(0)
    net = nn.Sequential(nn.Linear(2, 32), nn.Tanh(), nn.Linear(32, 2))
    opt = torch.optim.Adam(net.parameters(), 3e-3)
    for horizon, updates in stages:
        for _ in range(updates):
            s = wave(64, horizon + 1)
            s = s + 0.2 * torch.randn_like(s)  # a noisy sensor
            loss = nn.functional.mse_loss(rollout(net, s[:, 0], horizon), s[:, 1:])
            opt.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(net.parameters(), 1.0)
            opt.step()
    s = wave(500, 61)
    with torch.no_grad():
        error = (rollout(net, s[:, 0], 60) - s[:, 1:]).abs().mean((0, 2))
    return f"error at step 1 {error[0]:.3f}, at step 60 {error[-1]:.3f}"

print("one step only  ", train([(1, 600)]))
print("growing horizon", train([(1, 200), (5, 200), (20, 200)]))
```

**Watch out.** Compare at the horizon you are scored on. A model that is best one step ahead can be the worst at sixty.

More: [Scheduled sampling](https://arxiv.org/abs/1506.03099), [Curriculum learning](https://dl.acm.org/doi/10.1145/1553374.1553380)
