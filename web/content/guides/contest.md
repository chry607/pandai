The [ICAIC 2026 syllabus](/syllabus) has a section on the tasks themselves. This page has what it says, and what that means on PandAI.

## What to expect
From the syllabus, section 11:

> Tasks involve implementing and adapting solutions, training or using models, producing predictions, or choosing actions in interactive environments within the time and compute budget.
>
> A task may combine tabular data, images, text, audio, video, time series, sensor streams, or graphs.

And what not to expect:

> Solving a task simply by applying an off-the-shelf model or method unchanged.
>
> Questions that depend on memorizing obscure library APIs.

So the usual plan (a strong baseline early, then careful improvements that you check on your own validation data) is the right one. Knowing how to adapt a method counts for more than knowing many of them.

## Kinds of data
PandAI can give a solution any file, so every kind in the syllabus works. A problem's statement says what its files hold. These readers are among the [contest's packages](/docs):

| Data | Usual files | Read them with |
|---|---|---|
| Tables | `.csv`, `.parquet` | pandas, Polars |
| Images | `.png`, `.jpg`, `.npy` | Pillow, OpenCV, `np.load` |
| Text | `.txt`, `.jsonl` | Python, pandas |
| Audio | `.wav` | `scipy.io.wavfile` (`torchaudio.load` needs a package that isn't there) |
| Video | `.mp4`, frames in `.npz` | `cv2.VideoCapture`, `np.load` |
| Time series, sensors | `.csv`, `.npz`, `.h5` | pandas, NumPy, h5py |
| Graphs | lists of edges | `scipy.sparse.csgraph`, networkx (it comes with PyTorch) |
| Pretrained models | a folder in `data/public/` | `from_pretrained(folder, local_files_only=True)`, `torch.load` |

## Kinds of task
| You are asked to | What the judge does | More about it |
|---|---|---|
| Predict a label or a number | Compares with the hidden truth | [Tables](/syllabus/classical), [Images](/syllabus/vision), [Text and sound](/syllabus/language) |
| Mark boxes, regions or spans | Measures the overlap | [Object detection](/syllabus/vision#object-detection), [Sequence labeling](/syllabus/language#text-classification-and-sequence-labeling) |
| Say something about nodes, links or whole graphs | Compares with the hidden truth | [Graphs](/syllabus/graphs) |
| Forecast, or find what is odd | Compares with what happened | [Time series](/syllabus/time-series) |
| Find a path, a plan or a schedule | Checks that it is valid and measures its cost | [Search and planning](/syllabus/ai) |
| Play or steer | Runs the environment and asks your agent for each action. The agent never sees more than the statement says | [Reinforcement learning](/syllabus/rl) |
| Use a given language or vision model | Scores the answers with a program | [Foundation models](/syllabus/llm) |

## The limits
- **One file**, `solution.py` or `solution.ipynb`, up to 10 MB. It trains and predicts in one go.
- **Hardware:** 4 CPU cores and 32 GB of memory, or a T4 GPU with 16 GB. The T4 has no `bf16`: use `fp16`.
- **Time:** the problem's page says how long. 15 minutes on a CPU and 10 on a GPU are usual.
- **No internet.** Whatever a solution needs is in the kit, pretrained models included.
- **Packages:** [these 37](/docs) and Python's standard library, nothing else.

How submissions, scores and the leaderboard work is in [Using PandAI](/syllabus/students#contests).

## Books the syllabus recommends
The syllabus adds that the reading "does not add requirements": its topics are the scope.

- Classical AI: Russell and Norvig, [Artificial Intelligence: A Modern Approach](https://aima.cs.berkeley.edu/)
- Statistical learning: Hastie, Tibshirani and Friedman, [The Elements of Statistical Learning](https://hastie.su.domains/ElemStatLearn/)
- Reinforcement learning: Sutton and Barto, [Reinforcement Learning: An Introduction](http://incompleteideas.net/book/the-book-2nd.html)
- Deep learning: Goodfellow, Bengio and Courville, [Deep Learning](https://www.deeplearningbook.org/), free to read online

Supplementary:

- Bishop and Bishop (2024), [Deep Learning: Foundations and Concepts](https://www.bishopbook.com/), free to read online
- Murphy (2022, 2023), [Probabilistic Machine Learning](https://probml.github.io/pml-book/), both volumes
- Jurafsky and Martin (2026), [Speech and Language Processing](https://web.stanford.edu/~jurafsky/slp3/), free to read online
