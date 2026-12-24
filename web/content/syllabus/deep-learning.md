# Neural Networks and Deep Learning

Networks, how to train them, and how to find out why they don't train. Everything here is PyTorch.

## Perceptrons and multilayer networks
Layers of a linear map followed by a nonlinear function: $h = \phi(Wx + b)$. Without the nonlinearity any stack of layers is just one matrix.

- One wide hidden layer can approximate any continuous function. Depth gets there with fewer weights.
- **Capacity** grows with width and depth. The right size is one that can overfit, held back by regularization.
- On tables, a network needs scaled inputs and embeddings for categories, and still often loses to boosted trees. Average the two.
- **Perceptron basics**: a single unit with a step, $\text{sign}(w \cdot x + b)$, learns any classes that a straight line separates, and fails on XOR. **Multilayer perceptrons** (MLPs) solve it with one hidden layer.
- **Universal approximation intuition**: each ReLU unit adds one bend; with enough bends you can follow any curve. It says that good weights exist, not that training finds them.

```python
import torch
from torch import nn

torch.manual_seed(0)
x = torch.linspace(-3, 3, 256)[:, None]
y = torch.sin(2 * x)

def fit(net):
    optimizer = torch.optim.Adam(net.parameters(), lr=0.01)
    for _ in range(500):
        loss = nn.functional.mse_loss(net(x), y)
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
    return round(loss.item(), 4)

print("no nonlinearity", fit(nn.Sequential(nn.Linear(1, 64), nn.Linear(64, 1))))
print("with one       ", fit(nn.Sequential(nn.Linear(1, 64), nn.Tanh(), nn.Linear(64, 1))))
```

**Watch out.** First let the network memorize ten examples. If it can't, there is a bug, and more data or training won't help.

More: [torch.nn](https://docs.pytorch.org/docs/stable/nn.html)

## Activations and losses
The last layer and the loss belong together, and the target decides both.

| Target | Last layer | Loss |
|---|---|---|
| a number | nothing | `MSELoss`, or `HuberLoss` with outliers |
| a positive number | `softplus`, or fit the logarithm | `PoissonNLLLoss` for counts |
| one of $k$ classes | nothing: it takes logits | `CrossEntropyLoss` |
| several labels at once | nothing: it takes logits | `BCEWithLogitsLoss` |
| a similarity | normalize to length 1 | contrastive or triplet |

- Inside the network, ReLU is cheap but dies when its input stays negative; GELU and SiLU are smooth and don't. Sigmoid and tanh flatten out, and with them the gradient.
- Cross-entropy with a softmax gives the gradient $p - y$: large when wrong, small when right. Squared error on probabilities does not.
- **MSE** aims at the mean, **MAE** (`L1Loss`) at the median, **Huber** at something between: squared near zero, linear for outliers.
- **Margin losses**, such as hinge and triplet, are zero once the right answer is ahead by enough. Good for ranking and comparing.
- **Task-appropriate objectives**: if the metric can't be trained on directly, take a smooth relative of it, and choose the final model by the metric itself.

```python
import torch
from torch.nn import functional as F

logits = torch.tensor([[8.0, -8.0]], requires_grad=True)  # very sure, and wrong
target = torch.tensor([1])
F.cross_entropy(logits, target).backward()
print("cross-entropy", logits.grad)
logits.grad = None
F.mse_loss(logits.softmax(1), F.one_hot(target, 2).float()).backward()
print("squared error", logits.grad)  # almost nothing: it would never learn from this
```

**Watch out.** `CrossEntropyLoss` applies the softmax itself. Applying one before it still trains, only badly, and nothing warns you.

More: [Loss functions](https://docs.pytorch.org/docs/stable/nn.html#loss-functions)

## Backpropagation
The forward pass computes the loss and remembers what happened on the way. The backward pass goes through the same graph from the end to the start and multiplies local derivatives: one sweep gives the gradient for all weights.

- For a layer $z = xW$ with gradient $g = \partial L / \partial z$: $\partial L / \partial W = x^\top g$, and $g W^\top$ is passed on to the layer before.
- Where a value is used twice, the gradients **add up**. That is also why PyTorch adds to `.grad` until you clear it.
- **Gradient flow**: through many layers the factors multiply. Below 1 the gradient vanishes, above 1 it explodes. Residual connections, normalization and good initial weights keep it near 1.
- **Memory**: the forward values are kept for the backward pass. `torch.no_grad()` drops them when you only predict.

```python
import torch

torch.manual_seed(0)
x, y = torch.randn(8, 4), torch.randint(3, (8,))
W1, W2 = torch.randn(4, 5, requires_grad=True), torch.randn(5, 3, requires_grad=True)

z = x @ W1                                     # forward
h = z.clamp(min=0)
p = (h @ W2).softmax(1)
loss = -p[range(8), y].log().mean()

with torch.no_grad():                          # backward, by hand
    g = (p - torch.eye(3)[y]) / 8              # softmax with cross-entropy
    dW2 = h.T @ g
    dW1 = x.T @ ((g @ W2.T) * (z > 0))         # ReLU lets through where it was on
loss.backward()                                # and by PyTorch
print(torch.allclose(dW1, W1.grad, atol=1e-6), torch.allclose(dW2, W2.grad, atol=1e-6))
```

**Watch out.** The usual mistakes: gradients not cleared between steps, `.detach()`, `.item()` or NumPy in the middle of the graph, a tensor changed in place, and a sum where the mean was meant.

More: [Autograd mechanics](https://docs.pytorch.org/docs/stable/notes/autograd.html)

## Optimization for deep learning
Take a small batch, compute its gradient, make a step. All optimizers differ only in how they turn gradients into a step.

- **SGD with momentum** averages the directions: $v \leftarrow \mu v + g$, $w \leftarrow w - \eta v$. Good for convolutional networks, sensitive to the learning rate.
- **Adam** scales the step for each weight by the recent size of its gradients. **AdamW** keeps weight decay out of that scaling. It is the usual first choice.
- **Learning rate**: for AdamW try $10^{-3}$ from scratch and $2 \cdot 10^{-5}$ to $10^{-4}$ for fine-tuning. Look for the largest that doesn't blow up.
- **Warm-up** raises it over the first few percent of the steps, a **schedule** (cosine, one cycle) lowers it towards the end. The last, small steps bring much of the gain.
- **Clipping** the gradient's norm, often at 1, survives a bad batch.
- **Converged?** Judge by the validation curve. A noisy, flat training loss often falls again when the learning rate drops.

```python
import torch
from torch import nn

def train(opt, schedule, steps=400):
    torch.manual_seed(0)
    X = torch.randn(4000, 10)
    rule = (X[:, :1] * X[:, 1:2]).tanh() + 0.5 * X[:, 2:3]
    y = rule + 0.5 * torch.randn(4000, 1)  # noisy labels
    net = nn.Sequential(nn.Linear(10, 64), nn.GELU(), nn.Linear(64, 1))
    o = opt(net.parameters())
    s = torch.optim.lr_scheduler.OneCycleLR(o, o.defaults["lr"], total_steps=steps, pct_start=0.1) if schedule else None
    for _ in range(steps):
        i = torch.randint(4000, (64,))
        loss = nn.functional.mse_loss(net(X[i]), y[i])
        o.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        o.step()
        if s:
            s.step()
    return nn.functional.mse_loss(net(X), rule).item()

for name, opt in {"SGD": lambda p: torch.optim.SGD(p, 0.05, momentum=0.9), "AdamW": lambda p: torch.optim.AdamW(p, 0.02)}.items():
    print(name, f"constant {train(opt, False):.4f}, warm-up and cosine {train(opt, True):.4f}")
```

**Watch out.** Call `scheduler.step()` after `optimizer.step()`, and once per batch or once per epoch as the schedule was counted. Mixing that up leaves the learning rate far too high or near zero.

More: [torch.optim](https://docs.pytorch.org/docs/stable/optim.html)

## Initialization and normalization
Signals should keep their size on the way through the network, forwards and backwards.

- **Xavier** initialization fits tanh, **He** fits ReLU: the weights' variance is about $1/n$ and $2/n$ for $n$ inputs. PyTorch's defaults are fine for usual depths.
- **Batch norm** normalizes each channel over the batch. It speeds up convolutional networks, behaves differently in training and evaluation, and fails with tiny batches.
- **Layer norm** normalizes each example by itself. It is the one in transformers, and doesn't care about the batch.
- **Inputs** too: subtract the training mean and divide by its standard deviation. A pretrained model wants the numbers it was trained with.

```python
import torch
from torch import nn

torch.manual_seed(0)
for name, scale in [("too small", 0.5), ("He", 1.0), ("too large", 2.0)]:
    h = torch.randn(256, 512)
    for _ in range(20):
        w = torch.randn(512, 512) * scale * (2 / 512) ** 0.5
        h = torch.relu(h @ w)
    print(f"{name:10} size after 20 layers {h.std().item():.1e}")
```

**Watch out.** With batch norm, a model that is good in `train()` mode and bad in `eval()` mode has seen batches unlike the data: too small, or sorted by class.

More: [torch.nn.init](https://docs.pytorch.org/docs/stable/nn.init.html)

## Regularization
A network that can learn the training set by heart needs a reason not to.

- **Dropout** sets random activations to zero in training, so that no unit relies on another. 0.1 in transformers, up to 0.5 before the last layer. It is off in `eval()`.
- **Weight decay** pulls the weights towards zero at each step. 0.01 to 0.1 with AdamW; leave out biases and normalization layers.
- **Augmentation** is the strongest where you know what doesn't change the answer.
- **Label smoothing** asks for 0.9 instead of 1 for the right class: less overconfidence.
- **Early stopping** and **model selection**: keep the state with the best validation score, not the last one. An average of the weights over the last steps (EMA) is often better still.

```python
import torch
from sklearn.datasets import load_digits
from torch import nn

X, y = (torch.tensor(a) for a in load_digits(return_X_y=True))
X = X.float() / 16
order = torch.randperm(len(X), generator=torch.Generator().manual_seed(0))
few, rest = order[:150], order[150:]

def score(drop, decay, smooth):
    torch.manual_seed(0)
    net = nn.Sequential(nn.Linear(64, 256), nn.ReLU(), nn.Dropout(drop), nn.Linear(256, 10))
    opt = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=decay)
    for _ in range(200):
        opt.zero_grad()
        nn.functional.cross_entropy(net.train()(X[few]), y[few], label_smoothing=smooth).backward()
        opt.step()
    with torch.no_grad():
        out = net.eval()(X[rest])
    return (out.argmax(1) == y[rest]).float().mean().item(), nn.functional.cross_entropy(out, y[rest]).item()

for name, setting in {"nothing": (0, 0, 0), "dropout and decay": (0.5, 0.1, 0), "and smoothing": (0.5, 0.1, 0.1)}.items():
    print(name, "accuracy {:.3f}, log loss {:.3f}".format(*score(*setting)))
```

Smoothing raises the log loss here: the network was told not to be sure. Use it when the class counts, not the probability.

**Watch out.** First show that the model *can* overfit. Regularization on a model that is too weak, or has a bug, only hides the problem.

More: [Deep Learning](https://www.deeplearningbook.org/contents/regularization.html), “Regularization for Deep Learning”

## Embeddings and pooling
An **embedding** is a table with a learnt vector for each word, product or category. Things used in the same way end up close to each other.

- **Pooling** turns a sequence or an image of any size into one vector: the mean, the maximum, the first token, or a weighted mean whose weights are learnt (attention pooling).
- With padding, pool over the real positions only.
- Compare embeddings by cosine similarity, and normalize them first.
- Pretrained embeddings and a linear model on top make a strong baseline for text, images and sound within minutes.
- **Learned representations** exist for every input: words of a text, patches of an image, frames of audio, nodes of graphs, categories of a table. **Average**, maximum and attention pooling work on all of them.

```python
import torch
from torch import nn

def mean_pool(states, mask):
    """states: (batch, length, dim). mask: 1 for real tokens, 0 for padding."""
    mask = mask[..., None].to(states.dtype)
    return (states * mask).sum(1) / mask.sum(1).clamp(min=1)

torch.manual_seed(0)
table = nn.Embedding(1000, 16, padding_idx=0)
tokens = torch.tensor([[5, 9, 2, 0, 0], [5, 9, 2, 0, 0]])
tokens = torch.cat([tokens, torch.zeros(2, 20, dtype=torch.long)], 1)  # more padding
short, long = table(tokens[:1, :3]), table(tokens[:1])
print(torch.allclose(mean_pool(short, torch.ones(1, 3)), mean_pool(long, (tokens[:1] > 0))))
print("plain mean shrinks:", short.mean(1).norm().item(), long.mean(1).norm().item())
```

**Watch out.** Leave a row of the table for values you didn't see in training, and train it by replacing rare values with it.

More: [nn.Embedding](https://docs.pytorch.org/docs/stable/generated/torch.nn.Embedding.html)

## Convolutional networks
The same small filter slides over the whole input. It needs few weights, and finds a pattern wherever it is.

- Output size: $\lfloor (n + 2p - k)/s \rfloor + 1$ for input $n$, kernel $k$, padding $p$, stride $s$.
- The **receptive field** is the part of the input one output sees. It grows with depth, stride and dilation, and must cover what you want to recognize.
- Spatial size goes down, channels go up; global average pooling ends it, so any input size works.
- **Residual connections** $x + f(x)$ make deep networks trainable.
- One-dimensional convolutions suit time series and sound: quicker than recurrent networks, and often as good.

```python
import torch
from torch import nn

def block(a, b, stride=1, dilation=1):
    return nn.Sequential(nn.Conv1d(a, b, 5, stride, padding=2 * dilation, dilation=dilation, bias=False), nn.BatchNorm1d(b), nn.ReLU())

net = nn.Sequential(block(6, 32, 2), block(32, 64, 2), block(64, 128, dilation=4), nn.AdaptiveAvgPool1d(1), nn.Flatten(), nn.Linear(128, 5))
for length in (128, 300):  # any length works
    print(length, "->", tuple(net(torch.randn(8, 6, length)).shape))

x = torch.zeros(1, 6, 256, requires_grad=True)
net[:3].eval()(x)[0, :, 32].sum().backward()
print("one output sees", int((x.grad.abs().sum(1) > 0).sum()), "time steps")
```

**Watch out.** Shapes are `(batch, channels, height, width)`, while images come as `(height, width, channels)`. `permute`, don't `reshape`: a reshape runs and scrambles the picture.

More: [Convolution arithmetic](https://github.com/vdumoulin/conv_arithmetic)

## Recurrent sequence models
A hidden state is carried along the sequence and updated at each step: $h_t = f(h_{t-1}, x_t)$.

- Over long sequences the gradient is a product of many factors and **vanishes or explodes**. LSTM and GRU have gates that let it pass; clip it anyway.
- **Variable lengths**: pad, and tell the network with `pack_padded_sequence`, or read out the state at the last real step yourself.
- **Bidirectional** networks see the future as well. Fine for labelling a finished sequence, a leak for forecasting.
- They run step by step, so they are slow to train, and quick to use on a stream.
- Plain **RNNs** forget after some ten steps. **LSTMs** keep a second, protected state with three gates, **GRUs** do nearly as well with one state and two gates.
- **Teacher forcing**: when training a network that writes a sequence, give it the true previous element. It learns quicker, but never sees its own mistakes; mix in some of its own outputs towards the end.

```python
import torch
from torch import nn
from torch.nn.utils.rnn import pack_padded_sequence

class Reader(nn.Module):
    def __init__(self, inputs, hidden, classes):
        super().__init__()
        self.rnn = nn.GRU(inputs, hidden, batch_first=True, bidirectional=True)
        self.out = nn.Linear(2 * hidden, classes)

    def forward(self, x, lengths):
        packed = pack_padded_sequence(x, lengths.cpu(), batch_first=True, enforce_sorted=False)
        _, h = self.rnn(packed)  # the state after the last real step, in both directions
        return self.out(torch.cat([h[0], h[1]], 1))

torch.manual_seed(0)
net, x = Reader(4, 16, 3), torch.randn(2, 50, 4)
lengths = torch.tensor([50, 12])
changed = x.clone()
changed[1, 12:] = 99.0  # only the padding differs
print(torch.allclose(net(x, lengths), net(changed, lengths)))
```

**Watch out.** `output[:, -1]` is the state after the padding, not after the sequence.

More: [nn.GRU](https://docs.pytorch.org/docs/stable/generated/torch.nn.GRU.html)

## Attention and transformers
Every position looks at every other one and takes a weighted mean of what it finds: $\text{softmax}\!\left(\dfrac{QK^\top}{\sqrt{d}}\right)V$. The queries ask, the keys answer how well they fit, the values are what is passed on.

- **Positions**: attention itself doesn't know the order. Add position vectors, or use rotary embeddings.
- **Masks**: a *causal* one hides the future from a language model, a *padding* one hides the filling.
- A block is attention, then a feedforward network, each with a residual connection and layer norm (before it, which trains more stably).
- Time and memory grow with the **square of the length**.
- Transformers need a warm-up, and more data than convolutional networks, or pretraining.
- **Attention mechanisms** come in two kinds. In *self-attention* queries, keys and values come from the same sequence, in *cross-attention* the keys and values come from another one.
- **Encoder blocks** see everything, **decoder blocks** use causal masking and may look at an encoder. Without **positional information** both would treat a sentence as a bag of words.

```python
import torch
from torch.nn import functional as F

def attend(q, k, v, mask=None):
    scores = q @ k.transpose(-2, -1) / k.shape[-1] ** 0.5
    if mask is not None:
        scores = scores.masked_fill(~mask, float("-inf"))
    return scores.softmax(-1) @ v

torch.manual_seed(0)
q, k, v = torch.randn(3, 2, 4, 10, 16)  # batch 2, 4 heads, length 10, 16 numbers
causal = torch.ones(10, 10, dtype=torch.bool).tril()
ours = attend(q, k, v, causal)
print(torch.allclose(ours, F.scaled_dot_product_attention(q, k, v, is_causal=True), atol=1e-6))

v2 = v.clone()
v2[:, :, 7:] = 0  # changing the future leaves the first seven outputs alone
print(torch.equal(ours[:, :, :7], attend(q, k, v2, causal)[:, :, :7]))
```

**Watch out.** In PyTorch, `scaled_dot_product_attention` wants a mask that is `True` where attention is allowed, and `nn.MultiheadAttention` one that is `True` where it is *not*.

More: [Attention is all you need](https://arxiv.org/abs/1706.03762), [The illustrated transformer](https://jalammar.github.io/illustrated-transformer/)

## Autoencoders
Squeeze the input through a narrow code and rebuild it. What survives is a compact description.

- An **autoencoder** with linear layers finds the same space as PCA; nonlinear ones bend it.
- A **denoising** autoencoder gets a damaged input and must give the clean one, so it learns structure instead of copying. **Masked** modelling hides pieces, as BERT does.
- A **variational** autoencoder makes the code a distribution near a standard normal one. Then you can sample new examples: its loss is the reconstruction error plus $D(q(z \mid x) \,\|\, \mathcal{N}(0, I))$.
- Rows that are rebuilt badly are unlike the training data, which finds anomalies.
- An **undercomplete** autoencoder has a code smaller than the input, which forces it to choose what matters. The codes serve as compressed features.
- **Generation**: only the variational kind has a code you may sample from. Points between the codes of a plain one often decode to nonsense.

```python
import torch
from sklearn.datasets import load_digits
from torch import nn

torch.manual_seed(0)
X, y = load_digits(return_X_y=True)
X = torch.tensor(X / 16, dtype=torch.float32)
usual, odd = X[y != 0], X[y == 0]  # the model never sees a zero
net = nn.Sequential(nn.Linear(64, 64), nn.ReLU(), nn.Linear(64, 8), nn.ReLU(), nn.Linear(8, 64), nn.ReLU(), nn.Linear(64, 64))
optimizer = torch.optim.Adam(net.parameters(), lr=2e-3)
for step in range(1500):
    batch = usual[torch.randint(len(usual), (128,))]
    loss = nn.functional.mse_loss(net(batch + 0.1 * torch.randn_like(batch)), batch)  # noisy in, clean out
    optimizer.zero_grad()
    loss.backward()
    optimizer.step()
with torch.no_grad():
    print("error on digits it knows", ((net(usual) - usual) ** 2).mean().item(), "on zeros", ((net(odd) - odd) ** 2).mean().item())
```

**Watch out.** A large code just copies. A low error is no proof of a good representation; test it on the task you need it for.

More: [Auto-encoding variational Bayes](https://arxiv.org/abs/1312.6114)

## Transfer learning and fine-tuning
Start from a model that has seen millions of examples. It is the strongest move with little data.

- **Features only**: freeze the model, compute its outputs once, train a linear model on them. It takes minutes, and hardly overfits.
- **Fine-tune the head first**, then the rest with a learning rate 10 to 100 times smaller, smaller still for early layers.
- **LoRA** freezes the weights and learns a small low-rank change to them, $W + AB$: a fraction of the memory for large models.
- Prepare inputs exactly as the pretrained model expects: its tokenizer, its image size, its mean and deviation.
- Check what the model could do before as well: too much training on a narrow task erases it.
- The choice in one line: **feature extraction** with pretrained encoders for tens to hundreds of labels, **parameter-efficient fine-tuning** for large models, **full fine-tuning** for thousands of labels and a model that fits.
- **Catastrophic forgetting** is that loss of old skills. Small learning rates, few epochs, LoRA, and some old examples in each batch hold it back.

```python
import torch
from peft import LoraConfig, get_peft_model
from transformers import BertConfig, BertForSequenceClassification

torch.manual_seed(0)
# A tiny model with random weights. In a contest: from_pretrained(path to the folder you were given)
model = BertForSequenceClassification(BertConfig(vocab_size=1000, hidden_size=64, num_hidden_layers=2, num_attention_heads=4, intermediate_size=128))

for p in model.bert.parameters():  # features only
    p.requires_grad = False
print("head only", sum(p.numel() for p in model.parameters() if p.requires_grad))

lora = get_peft_model(model, LoraConfig(task_type="SEQ_CLS", r=4, lora_alpha=8, target_modules=["query", "value"]))
lora.print_trainable_parameters()
```

**Watch out.** There is no network in a contest's run. Load pretrained files from the problem's folder, with `local_files_only=True` so that a wrong path fails at once.

More: [PEFT](https://huggingface.co/docs/peft), [Fine-tuning with Transformers](https://huggingface.co/docs/transformers/training)

## Self-supervised and contrastive learning
Make the labels from the data itself: hide a word and predict it, or show two crops of one picture and ask for the same vector.

- **Contrastive** learning pulls two views of one example together and pushes others apart. The InfoNCE loss is a cross-entropy in which the right class is the partner.
- The **augmentations** decide what the vector ignores. Cropping and colour changes teach that both don't matter; if colour matters in your task, leave that one out.
- Large batches give more negatives. The temperature says how much the hard ones count.
- **Judge it** on a task: a linear classifier or nearest neighbours on the frozen vectors.
- **Pretext tasks**: fill in what is hidden, put pieces in order, tell the rotation. The task itself is worthless, the features it needs are not.
- **Positive and negative pairs** make or break **contrastive objectives**: a "negative" that shows the same thing teaches the wrong lesson.
- **Representation evaluation**: compare with a random network and with a pretrained one, on the same few labels.

```python
import torch
from sklearn.datasets import load_digits
from sklearn.linear_model import LogisticRegression
from torch import nn
from torch.nn import functional as F

torch.manual_seed(0)
X, y = load_digits(return_X_y=True)
X = torch.tensor(X / 16, dtype=torch.float32)

def view(x):  # turn, scale and shift each picture a little, and add noise
    n, angle, size = len(x), 0.7 * torch.rand(len(x)) - 0.35, 0.85 + 0.3 * torch.rand(len(x))
    c, s, shift = size * angle.cos(), size * angle.sin(), 0.5 * torch.rand(2, n) - 0.25
    grid = F.affine_grid(torch.stack([c, -s, shift[0], s, c, shift[1]], 1).view(n, 2, 3), (n, 1, 8, 8), align_corners=False)
    return F.grid_sample(x.view(n, 1, 8, 8), grid, align_corners=False).flatten(1) + 0.1 * torch.randn_like(x)

body, head = nn.Sequential(nn.Linear(64, 512), nn.ReLU(), nn.Linear(512, 128), nn.ReLU()), nn.Linear(128, 32)
optimizer = torch.optim.Adam([*body.parameters(), *head.parameters()], lr=1e-3)
for step in range(1000):
    batch = X[torch.randperm(len(X))[:256]]
    a, b = (F.normalize(head(body(view(batch))), dim=1) for _ in range(2))
    loss = F.cross_entropy(a @ b.T / 0.5, torch.arange(256))  # my partner is on the diagonal
    optimizer.zero_grad()
    loss.backward()
    optimizer.step()
with torch.no_grad():
    Z = F.normalize(body(X), dim=1).numpy()
for name, data in [("pixels", X.numpy()), ("learnt", Z)]:  # now 50 labels
    model = LogisticRegression(C=10, max_iter=5000).fit(data[:50], y[:50])
    print(name, round(model.score(data[50:], y[50:]), 3))
```

**Watch out.** If all vectors become equal, the loss can still look fine in methods without negatives. Watch the spread of the vectors.

More: [SimCLR](https://arxiv.org/abs/2002.05709)

## Training diagnosis
Forward, loss, backward, step. When it goes wrong, the curves say what kind of wrong.

| You see | Probably | Try |
|---|---|---|
| the loss jumps or becomes `nan` | too large a step | a lower learning rate, warm-up, clipping the gradient |
| it doesn't fall at all | a bug, or dead units | memorize one batch, look at the gradient of each layer |
| training falls, validation rises | overfitting | augmentation, weight decay, stopping earlier |
| both stay high | too weak | a larger model, longer training, a higher learning rate |

- **Schedules**: warm up for a few percent of the steps, then decay (cosine). It is worth more than a better optimizer.
- **Curriculum**: easy examples or short sequences first, then harder ones.
- **Forgetting**: training on something new overwrites the old. Mix old examples in, or use a smaller learning rate for early layers.
- Change one thing per run, with the same seed.
- **Gradient checks**: print the norm of each layer's gradient after `backward()`. Zeros point to **dead activations** or a detached graph, thousands to an unstable loss.
- **Underfitting** shows as a high training loss: fix that first, since regularization can only make it worse.
- **Systematic ablations**: from the working version, take away one piece at a time. That tells which of your tricks do anything.

```python
import torch
from torch import nn

torch.manual_seed(0)
net = nn.Sequential(*[layer for _ in range(12) for layer in (nn.Linear(32, 32), nn.Sigmoid())], nn.Linear(32, 1))
x, y = torch.randn(64, 32), torch.randn(64, 1)
nn.functional.mse_loss(net(x), y).backward()
sizes = [m.weight.grad.norm().item() for m in net if isinstance(m, nn.Linear)]
print("first layer", f"{sizes[0]:.1e}", "last layer", f"{sizes[-1]:.1e}")  # it vanishes on the way back

norm = nn.utils.clip_grad_norm_(net.parameters(), max_norm=1.0)  # before optimizer.step()
print("norm before clipping", round(norm.item(), 2))
```

**Watch out.** Forgetting `optimizer.zero_grad()` adds up the gradients of all steps. Forgetting `net.eval()` leaves dropout on when you validate.

More: [A recipe for training neural networks](https://karpathy.github.io/2019/04/25/recipe/)
