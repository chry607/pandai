These are ICAIC's official packages for 2026 in the versions the judge has: Python 3.13 and 37 packages. A solution may import them, what they bring along, and [Python's standard library](/docs/python?in=The%20Python%20Standard%20Library), and nothing else. Each name leads to its documentation here, and the list beside this page unfolds to every function.

In the documentation `/` goes to the search. Type a package's name and press Tab to search only that one, choose with the arrow keys, open with Enter.

The rule holds in practice too. `pandai test` and `pandai submit` hide whatever else you have installed, so a solution can't work on your computer and then fail on the judge because of a package.


## Core AI/ML
| Package | Version | For |
|---|---|---|
| [torch](/docs/torch) | 2.14.1 | Tensors, networks, training. `import torch` |
| [torchvision](/docs/torchvision) | 0.29.2 | Image models, transforms, box operations |
| [torchaudio](/docs/torchaudio) | 2.11.1 | Spectrograms and other audio transforms |
| [transformers](/docs/transformers) | 5.17.0 | Pretrained text, vision, audio and multimodal models |
| [accelerate](/docs/accelerate) | 1.15.0 | Placing models on devices, mixed precision |
| [peft](/docs/peft) | 0.21.3 | LoRA and other small adapters |
| [trl](/docs/trl) | 1.13.0 | Fine-tuning language models: SFT, DPO, GRPO |
| [scikit-learn](/docs/sklearn) | 1.9.1 | Classical models, validation, metrics. `import sklearn` |
| [xgboost](/docs/xgboost) | 3.4.1 | Boosted trees |
| [lightgbm](/docs/lightgbm) | 4.7.0 | Boosted trees, quick on large tables |
| [catboost](/docs/catboost) | 1.2.10 | Boosted trees, good with categories |
| [sentence-transformers](/docs/sentence_transformers) | 6.0.1 | Embeddings and rerankers. `import sentence_transformers` |
| [datasets](/docs/datasets) | 5.0.1 | Loading and mapping data sets, from local files here |
| [evaluate](/docs/evaluate) | 0.4.6 | Metrics. Many load a script from the internet, which isn't there |
| [spacy](/docs/spacy) | 3.8.21 | Tokenizing and tagging. Its trained pipelines aren't installed: `spacy.blank("en")` |
| [nltk](/docs/nltk) | 3.10.4 | Classic text tools. Its corpora aren't installed |
| [gensim](/docs/gensim) | 4.4.0 | Word vectors and topic models |

## Reinforcement learning
| Package | Version | For |
|---|---|---|
| [gymnasium](/docs/gymnasium) | 1.4.0 | Environments for reinforcement learning |

## Data processing
| Package | Version | For |
|---|---|---|
| [numpy](/docs/numpy) | 2.5.5 | Arrays |
| [pandas](/docs/pandas) | 3.0.6 | Tables |
| [scipy](/docs/scipy) | 1.18.1 | Optimization, statistics, signals, sparse matrices |
| [polars](/docs/polars) | 1.44.2 | Fast tables |
| [pyarrow](/docs/pyarrow) | 25.0.1 | Parquet files |
| [h5py](/docs/h5py) | 3.16.0 | HDF5 files |

## Computer vision
| Package | Version | For |
|---|---|---|
| [opencv-python-headless](/docs/cv2) | 5.0.0.93 | Image and video processing. `import cv2` |
| [pillow](/docs/PIL) | 12.3.0 | Opening and saving images. `from PIL import Image` |
| [scikit-image](/docs/skimage) | 0.26.0 | Classic image analysis. `import skimage` |
| [albumentations](/docs/albumentations) | 2.0.8 | Augmentation, with masks and boxes |

## Visualization
| Package | Version | For |
|---|---|---|
| [matplotlib](/docs/matplotlib) | 3.11.2 | Plots |
| [seaborn](/docs/seaborn) | 0.13.2 | Statistical plots |
| [plotly](/docs/plotly) | 7.1.0 | Interactive plots |

## Utilities and training
| Package | Version | For |
|---|---|---|
| [tqdm](/docs/tqdm) | 4.70.2 | Progress bars |
| [joblib](/docs/joblib) | 1.6.0 | Parallel loops, saving models |
| [tensorboard](/docs/tensorboard) | 2.21.0 | Training curves, on your own computer |
| [pytorch-lightning](/docs/pytorch_lightning) | 2.6.6 | Training loops. `import pytorch_lightning` |
| [pydantic](/docs/pydantic) | 2.13.5 | Checking structured data, such as a model's JSON |
| [pyyaml](/docs/yaml) | 6.0.5 | YAML files. `import yaml` |

## What comes along
Packages that these need are there too. The useful ones: `networkx` for graphs, `sympy` for algebra, `tokenizers` for training a tokenizer, `safetensors` for model files, `torchmetrics` for metrics in PyTorch, `rich` for readable output.

## What is not there
- **TensorFlow and Keras.**
- `statsmodels`, `librosa`, `timm`, `einops`, `bitsandbytes`, `vllm`, `tslearn`. The [syllabus pages](/syllabus) show how to do without them.
- `torchcodec`, which `torchaudio.load` needs. Read `.wav` files with `scipy.io.wavfile`.
- The internet. `!pip install` does nothing on the judge, and nothing can be downloaded, models and corpora included.

## Get the same versions
The install command under [Command line](/tokens) brings all of them in these versions. Later, `pandai --update` keeps them right.
