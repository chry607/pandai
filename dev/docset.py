"""Builds web/content/docs.sqlite, the website's Docs: Python's standard library and every contest
package (grader/image.py), each at the version the contest has.

    uv venv --python 3.13 dev/data/docset/env
    uv pip install --python dev/data/docset/env -r env/requirements-contest.txt sphinx numpydoc lxml
    dev/data/docset/env/bin/python dev/docset.py                 # everything, about 10 minutes
    dev/data/docset/env/bin/python dev/docset.py torch cv2       # only these again; the rest stays

Only needed when ICAIC changes its versions. Python, NumPy, pandas and scikit-learn offer their
official pages as an archive. The others' pages are written here by Sphinx from the docstrings in the
installed package, for the names in the project's own index (objects.inv). Downloads and half-done
work are in dev/data/docset, which git ignores.
"""
import importlib
import inspect
import io
import os
import random
import re
import sqlite3
import sys
import tarfile
import urllib.request
import warnings
import zipfile
import zlib
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from dataclasses import dataclass, field
from html import escape
from importlib.metadata import distribution
from pathlib import Path
from posixpath import dirname, join, normpath
from urllib.parse import unquote, urldefrag

ROOT = Path(__file__).resolve().parents[1]
WORK, OUT = ROOT / "dev/data/docset", ROOT / "web/content/docs.sqlite"
sys.path[:0] = [str(ROOT), str(ROOT / "dev")]
from grader.image import PACKAGES  # noqa: E402


@dataclass
class Set:
    id: str  # the import name, and the address: /docs/numpy
    line: str
    site: str  # the official documentation. objects.inv is there, unless `find` is set
    style: str = "numpy"  # how the docstrings are written: numpy, google, markdown or opencv
    drop: str = r"$^"  # names to leave out
    find: tuple = ()  # for a project without an index: the modules whose public names are documented
    archive: str = ""  # the official pages, if they can be downloaded
    pages: str = ""  # which of them
    title: str = ""
    version: str = ""
    group: str = ""
    names: dict = field(default_factory=dict)


HF = "https://huggingface.co/docs/"
SETS = {
    "torch": Set("torch", "Tensors, networks and training", "https://docs.pytorch.org/docs/2.14/", "google",
                 drop=r"torch\.(ao|distributed|export|fx|jit|onnx|package|testing|monitor|_|utils\.(mobile|bottleneck|"
                      r"module_tracker|benchmark)|nn\.intrinsic|nn\.quantiz|nn\.qat|cpu|mtia|xpu|accelerator|futures)"),
    "torchvision": Set("torchvision", "Image models, transforms and box operations",
                       "https://docs.pytorch.org/vision/0.29/", "google"),
    "torchaudio": Set("torchaudio", "Spectrograms and other audio transforms",
                      "https://docs.pytorch.org/audio/2.11/", "google"),
    "transformers": Set("transformers", "Pretrained text, vision, audio and multimodal models",
                        HF + "transformers/v5.17.0/en/", "markdown"),
    "accelerate": Set("accelerate", "Placing models on devices, mixed precision", HF + "accelerate/v1.15.0/en/", "markdown"),
    "peft": Set("peft", "LoRA and other small adapters", HF + "peft/v0.21.0/en/", "markdown"),
    "trl": Set("trl", "Fine-tuning language models: SFT, DPO, GRPO", HF + "trl/v1.13.0/en/", "markdown"),
    "scikit-learn": Set("sklearn", "Classical models, validation and metrics", "https://scikit-learn.org/1.9/",
                        archive="https://scikit-learn.org/1.9/_downloads/scikit-learn-docs.zip",
                        pages=r"(modules|api|datasets|computing)/|(getting_started|common_pitfalls|glossary|inspection|"
                              r"model_selection|model_persistence|supervised_learning|unsupervised_learning|user_guide|"
                              r"data_transforms|visualizations|datasets|computing|machine_learning_map)\.html"),
    "xgboost": Set("xgboost", "Boosted trees", "https://xgboost.readthedocs.io/en/stable/",
                   drop=r"xgboost\.(spark|dask|testing|collective|tracker)"),
    "lightgbm": Set("lightgbm", "Boosted trees, quick on large tables", "https://lightgbm.readthedocs.io/en/v4.7.0/"),
    "catboost": Set("catboost", "Boosted trees, good with categories", "https://catboost.ai/docs/en/",
                    find=("catboost", "catboost.utils", "catboost.metrics", "catboost.text_processing")),
    "sentence-transformers": Set("sentence_transformers", "Embeddings and rerankers", "https://sbert.net/", "google"),
    "datasets": Set("datasets", "Loading and mapping data sets, from local files in a contest",
                    HF + "datasets/v5.0.1/en/", "markdown"),
    "evaluate": Set("evaluate", "Metrics. Many load a script from the internet, which a contest doesn't have",
                    HF + "evaluate/v0.4.6/en/", "markdown"),
    "spacy": Set("spacy", "Tokenizing and tagging. The trained pipelines aren't installed: use spacy.blank(\"en\")",
                 "https://spacy.io/api/", "plain",
                 find=("spacy", "spacy.language", "spacy.tokens", "spacy.vocab", "spacy.tokenizer", "spacy.matcher",
                       "spacy.pipeline", "spacy.training", "spacy.scorer", "spacy.util", "spacy.displacy", "spacy.lookups",
                       "spacy.strings", "spacy.vectors", "spacy.morphology", "spacy.lexeme", "spacy.kb")),
    "nltk": Set("nltk", "Classic text tools. The corpora aren't installed", "https://www.nltk.org/", "google",
                drop=r"nltk\.(app|draw|test|toolbox|book|sem|inference|ccg|chat|cli|twitter|parse\.(malt|corenlp|stanford)|"
                     r"tag\.(stanford|senna)|classify\.(weka|megam|tadm)|corpus\.reader\.(ycoe|nkjp|ipipan|childes|verbnet|"
                     r"framenet|propbank|nombank|crubadan|lin|knbc|sinica|mte|bnc|cmudict|semcor|switchboard|timit|rte|"
                     r"udhr|xmldocs|nps_chat|aligned|panlex|pl196x|bcp47|markdown|opinion|comparative|reviews|ieer|"
                     r"indian|chasen|dependency|chunked|conll|ppattach|senseval|toolbox|twitter|string_category|util))"),
    "gensim": Set("gensim", "Word vectors and topic models", "https://radimrehurek.com/gensim/",
                  drop=r"gensim\.(scripts|test|_|corpora\.(sharded|opinosis)|similarities\.fastss)"),
    "gymnasium": Set("gymnasium", "Environments for reinforcement learning", "https://gymnasium.farama.org/v1.4.0/", "google"),
    "numpy": Set("numpy", "Arrays", "https://numpy.org/doc/2.5/", archive="https://numpy.org/doc/2.5/numpy-html.zip",
                 pages=r"reference/(?!c-api|swig|simd|security)|user/(?!c-info|building|howtos_index)|glossary\.html"),
    "pandas": Set("pandas", "Tables", "https://pandas.pydata.org/pandas-docs/version/3.0/",
                  archive="https://pandas.pydata.org/pandas-docs/version/3.0/pandas.zip",
                  pages=r"reference/|user_guide/|getting_started/(?!install)"),
    "scipy": Set("scipy", "Optimization, statistics, signals and sparse matrices", "https://docs.scipy.org/doc/scipy/"),
    "polars": Set("polars", "Fast tables", "https://docs.pola.rs/api/python/stable/"),
    "pyarrow": Set("pyarrow", "Parquet files and columns in memory", "https://arrow.apache.org/docs/25.0/",
                   drop=r"pyarrow\.(flight|gandiva|substrait|cuda|orc|acero|_|lib\.|interchange)"),
    "h5py": Set("h5py", "HDF5 files", "https://docs.h5py.org/en/3.16.0/", "google"),
    "opencv-python-headless": Set("cv2", "Image and video processing", "https://docs.opencv.org/5.x/", "opencv",
                                  find=("cv2", "cv2.dnn", "cv2.ml", "cv2.fisheye", "cv2.aruco", "cv2.flann", "cv2.utils",
                                        "cv2.videoio_registry", "cv2.segmentation")),
    "pillow": Set("PIL", "Opening, changing and saving images", "https://pillow.readthedocs.io/en/stable/", "google",
                  drop=r"PIL\.(\w+ImagePlugin|\w+StubImagePlugin|ImageTk|ImageQt|ImageWin|ImageCms|ImageGrab|_|PSDraw|PdfParser)"),
    "scikit-image": Set("skimage", "Classic image analysis", "https://scikit-image.org/docs/0.26.x/"),
    "albumentations": Set("albumentations", "Augmentation, with masks and boxes", "https://albumentations.ai/docs/", "google",
                          find=("albumentations", "albumentations.pytorch")),
    "matplotlib": Set("matplotlib", "Plots", "https://matplotlib.org/3.11.2/",
                      drop=r"matplotlib\.(backend|tests|testing|sphinxext|_|ft2font|dviread|type1font|texmanager|mathtext|"
                           r"font_manager|afm|bezier|category|docstring|layout_engine|hatch|sankey|tri\.Trap|units|"
                           r"blocking|widgets|projections)|mpl_toolkits\.(axisartist|axes_grid1\.(parasite|mpl))|dateutil"),
    "seaborn": Set("seaborn", "Statistical plots", "https://seaborn.pydata.org/"),
    "plotly": Set("plotly", "Interactive plots", "https://plotly.com/python-api-reference/",
                  drop=r"plotly\.graph_objects\.\w+\.|plotly\.graph_objects\.Figure\.(add_(?!trace|annotation|shape|hline|vline|"
                       r"hrect|vrect|layout_image)|select_|for_each_|plotly_)|plotly\.graph_objs|plotly\.(validat|_|matplotlylib)"
                       r"|plotly\.graph_objects\.(FigureWidget|Frame)\b"),
    "tqdm": Set("tqdm", "Progress bars", "https://tqdm.github.io/docs/tqdm/", find=("tqdm", "tqdm.contrib", "tqdm.contrib.concurrent")),
    "joblib": Set("joblib", "Parallel loops, saving models", "https://joblib.readthedocs.io/en/stable/"),
    "tensorboard": Set("tensorboard", "Training curves, on your own computer. In PyTorch: torch.utils.tensorboard",
                       "https://www.tensorflow.org/tensorboard/", "google", find=("tensorboard.summary", "tensorboard.program")),
    "pytorch-lightning": Set("pytorch_lightning", "Training loops", "https://lightning.ai/docs/pytorch/2.6.6/", "google",
                             drop=r"lightning\.(app|fabric\.(?!Fabric))"),
    "pydantic": Set("pydantic", "Checking structured data, such as a model's JSON", "https://docs.pydantic.dev/2.13/", "markdown",
                    drop=r"pydantic_|pydantic\.(v1|mypy|deprecated|_|json_schema\.Gen|plugin)"),
    "pyyaml": Set("yaml", "YAML files", "https://pyyaml.org/wiki/PyYAMLDocumentation", find=("yaml",)),
}
PY = Set("python", "The language and its standard library", "https://docs.python.org/3.13/", title="Python", version="3.13.18",
         archive="https://www.python.org/ftp/python/doc/3.13.18/python-3.13.18-docs-html.tar.bz2",
         pages=r"(library|reference|tutorial|howto)/(?!tkinter|idle|turtle|distribution|curses|msilib|pyporting|cporting)|glossary\.html")


def all_sets():
    """In ICAIC's order, with its names and versions."""
    out = [PY]
    for group, pins in PACKAGES.items():
        for pin in pins:
            name, version = pin.split("==")
            s = SETS[name]
            s.title, s.version, s.group = name, version, group
            out.append(s)
    return out


# ---- the names a project documents

def fetch(url, path):
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "docset-builder/1.0"}), timeout=300) as r:
            path.write_bytes(r.read())
    return path


def index(s):
    """{full name: (kind, address of its official page)} from objects.inv."""
    raw = fetch(s.site + "objects.inv", WORK / "index" / f"{s.id}.inv").read_bytes()
    out = {}
    for line in zlib.decompress(raw.split(b"\n", 4)[4]).decode().splitlines():
        m = re.match(r"(.+?)\s+py:(\w+)\s+-?\d+\s+(\S+)\s", line)
        if m:
            name = re.sub(r"^lightning\.pytorch\.", "pytorch_lightning.", m[1])
            out.setdefault(name, (m[2], s.site + m[3].replace("$", m[1])))
    return out


def resolve(name):
    parts = name.split(".")
    for i in range(len(parts), 0, -1):
        try:
            o = importlib.import_module(".".join(parts[:i]))
        except Exception:  # noqa: BLE001  some raise anything while they are imported
            continue
        for p in parts[i:]:
            o = inspect.getattr_static(o, p) if p.startswith("__") else getattr(o, p)
        return o
    raise ImportError(name)


def discover(s):
    """The same for a project without an index: what its modules offer under a public name."""
    out, seen = {}, set()
    for mod in s.find:
        try:
            m = importlib.import_module(mod)
        except Exception:  # noqa: BLE001
            continue
        for n in sorted(getattr(m, "__all__", None) or vars(m)):
            o = getattr(m, n, None)
            if n.startswith("_") or not callable(o) or id(o) in seen or not inspect.getdoc(o):
                continue
            if (getattr(o, "__module__", None) or s.id).split(".")[0] != s.id:
                continue
            seen.add(id(o))
            out[f"{mod}.{n}"] = ("class" if inspect.isclass(o) else "function", s.site)
            if inspect.isclass(o):
                for k in dir(o):
                    owner = next((c for c in o.__mro__ if k in vars(c)), object)
                    if not k.startswith("_") and owner.__module__.split(".")[0] == s.id and inspect.getdoc(getattr(o, k, None)):
                        out[f"{mod}.{n}.{k}"] = ("method" if callable(getattr(o, k, None)) else "property", s.site)
    return out


# ---- pages from docstrings

MANY = 45  # a class with more methods gets a page for each of them


def write_stubs(s, src):
    """A page for each function and class; methods are on their class's page. {page: (kind, official page)}"""
    names = discover(s) if s.find else index(s)
    objects = {}
    for name, (kind, url) in names.items():
        if re.match(s.drop, name) or re.search(r"\._|\.__(?!init__|call__|getitem__)", name) or kind in ("parameter", "type"):
            continue
        try:
            o = resolve(name)
        except Exception:  # noqa: BLE001  in the index, but not in the package that is installed
            continue
        doc = inspect.getdoc(o) or ""
        plain = not (callable(o) or inspect.ismodule(o) or inspect.isdatadescriptor(o))
        if plain and doc == (inspect.getdoc(type(o)) or ""):
            doc = ""  # a constant: what it says is about its type
        kind = ("module" if inspect.ismodule(o) else "class" if inspect.isclass(o) else
                "data" if plain else "property" if not callable(o) else "function")
        if doc or kind == "class":
            objects[name] = (kind, url, len(doc))
    classes = {n for n, (kind, *_) in objects.items() if kind == "class"}
    members = {}
    for n, (kind, *_) in objects.items():
        owner = n.rpartition(".")[0]
        if owner in classes and kind != "class":
            members.setdefault(owner, []).append(n)
    in_class = {m for ms in members.values() for m in ms}
    # One thing under two names, such as torch.optim.Adam and torch.optim.adam.Adam: the shorter one.
    short, alias = {}, {}
    for n in sorted((n for n, (kind, *_) in objects.items() if n not in in_class and kind in ("function", "class")), key=len):
        o = resolve(n)
        if short.setdefault(id(o), n) != n:
            alias[n] = short[id(o)]
    pages = {}

    def write(name, kind, body):
        pages[name] = (kind, objects[name][1])
        # Numbered: on a Mac torch.tensor and torch.Tensor would be the same file.
        (src / f"p{len(pages)}.rst").write_text(f"{name}\n{'=' * len(name)}\n\n{body}\n")

    how = {"function": "function", "class": "class", "data": "data", "property": "property", "module": "module"}
    for n, (kind, _, size) in objects.items():
        if n in in_class or n in alias or n.rpartition(".")[0] in alias or (kind == "module" and size < 200):
            continue
        body = f".. auto{how[kind]}:: {n}\n" + ("   :no-value:\n" if kind == "data" else "   :no-members:\n" if kind == "module" else "")
        ms = members.get(n, [])
        if len(ms) > MANY:
            body += "\n.. rubric:: Methods and properties\n\n.. autosummary::\n   :nosignatures:\n\n" + "".join(f"   {m}\n" for m in ms)
            for m in ms:
                kind_m = "property" if objects[m][0] in ("property", "data") else "method"
                write(m, "method", f".. auto{kind_m}:: {m}\n")
        else:
            for m in ms:
                kind_m = "property" if objects[m][0] == "property" else "attribute" if objects[m][0] == "data" else "method"
                body += f"\n   .. auto{kind_m}:: {m}\n"
        write(n, kind, body)
    return pages, alias


ROLES = {"func", "class", "meth", "mod", "attr", "obj", "exc", "data", "const", "math", "ref", "doc", "term", "pep", "rfc", "sub",
         "sup", "code", "file", "envvar", "kbd", "any", "abbr", "samp", "command", "program", "option", "numref", "eq"}


def fix_docstring(app, what, name, obj, options, lines):
    """What Sphinx can't read, in words it can. Runs before the section headings are parsed."""
    text = "\n".join(lines)
    style = app.config.docset_style
    if style == "opencv":
        text = from_doxygen(text)
    elif style == "markdown" or "```" in text:
        text = from_markdown(text)
    elif style == "plain":  # spaCy: "name (type): what it is", and RETURNS (type): …
        text = re.sub(r"^(\w+) \((.+?)\): (.*(?:\n[ \t]+.*)*)", r":param \1: \3\n:type \1: ``\2``", text, flags=re.M)
        text = re.sub(r"^(RETURNS|YIELDS)(?: \((.+?)\))?: ?", lambda m: f":returns: {f'(*{m[2]}*) ' if m[2] else ''}", text, flags=re.M)
        text = re.sub(r"^DOCS: \S+", "", text, flags=re.M)
    text = re.sub(r":([a-zA-Z][\w:+-]*):`(?!`)([^`]+)`",
                  lambda m: m[0] if m[1].removeprefix("py:") in ROLES else f"``{m[2]}``", text)
    lines[:] = text.split("\n")


def from_markdown(text):
    kept = []

    def keep(rst):
        kept.append(rst)
        return f"\x00{len(kept) - 1}\x00"

    def code(m):
        body = "\n".join(line.removeprefix(m[1]) for line in m[3].split("\n"))
        lang = re.match(r"\w*", m[2])[0] or "python"
        return "\n" + "\n".join([f"{m[1]}.. code-block:: {'python' if lang in ('py', 'python', 'pycon') else 'text'}", ""]
                                + [f"{m[1]}   {line}" for line in body.split("\n")]) + "\n"

    def note(m):
        inner = "\n".join(f"{m[1]}   {line.strip()}" for line in m[3].strip().split("\n"))
        return f"\n{m[1]}.. {'warning' if 'warning' in m[2] or 'aution' in m[2] else 'note'}::\n\n{inner}\n"

    text = re.sub(r"^([ \t]*)```([^\n`]*)\n(.*?)\n[ \t]*```[ \t]*$", lambda m: re.sub(r"(?s).+", lambda x: keep(x[0]), code(m)),
                  text, flags=re.M | re.S)
    text = re.sub(r"^([ \t]*)<Tip([^>]*)>\s*(.*?)</Tip>", note, text, flags=re.M | re.S)
    text = re.sub(r"</?(hfoptions?|frameworkcontent|pt|small|div|br|docstring)\b[^>]*>", "", text)
    text = re.sub(r'^([ \t]*)!!! (\w+)(?: "([^"]*)")?[ \t]*$', lambda m: f"{m[1]}.. {'warning' if m[2] in ('warning', 'danger') else 'note'}::\n", text, flags=re.M)
    text = re.sub(r"^([ \t]*)> \[!(\w+)\]\n((?:[ \t]*>.*\n?)+)",
                  lambda m: f"{m[1]}.. {'warning' if m[2] in ('WARNING', 'CAUTION') else 'note'}::\n\n"
                  + re.sub(r"^[ \t]*> ?", m[1] + "   ", m[3], flags=re.M) + "\n", text, flags=re.M)
    text = re.sub(r"\$\$(.+?)\$\$", lambda m: keep(f":math:`{m[1].strip()}`"), text, flags=re.S)
    text = re.sub(r"\[`(~?)([\w.]+)(?:\(\))?`\](?:\[[^\]]*\]|\([^)]*\))?", lambda m: keep(f":obj:`{m[1]}{m[2]}`"), text)
    text = re.sub(r"(?<!!)\[([^\]\[\n]+)\]\((https?://[^)\s]+)\)",
                  lambda m: keep("`{} <{}>`__".format(re.sub(r"[`<>]", "", m[1]), m[2])), text)
    text = re.sub(r"!?\[([^\]\[\n]+)\](?:\([^)\n]*\)|\[[\w.:-]*\])", r"\1", text)
    text = re.sub(r"(?<![`\\:\w])`([^`\n]+)`(?!`)", lambda m: keep(f"``{m[1]}``"), text)
    text = re.sub(r"^([ \t]*)#{1,6} (.+)$", r"\1.. rubric:: \2\n", text, flags=re.M)
    for _ in range(3):
        text = re.sub(r"\x00(\d+)\x00", lambda m: kept[int(m[1])], text)
    # A list needs an empty line before it in reStructuredText.
    return re.sub(r"^((?![ \t]*[-*+] |[ \t]*$)[^\n]*\S[^\n]*)\n(?=[ \t]*[-*] )", r"\1\n\n", text, flags=re.M)


def from_doxygen(text):
    if not re.search(r"^\. {3}", text, re.M):
        return text
    body = re.sub(r"^\. {0,3}", "", text, flags=re.M)
    if len(re.findall(r"^ \*(?: |$)", body, re.M)) > 2:  # the stars of a C comment
        body = re.sub(r"^ \* ?", "", body, flags=re.M)
    # What a parameter means may take several lines; reStructuredText wants them indented.
    body = re.sub(r"^ *@(?:param|returns?)\b.*(?:\n(?! *[@.-]|\s*\n).+)*", lambda m: re.sub(r"\s*\n\s*", " ", m[0]), body, flags=re.M)
    body = re.sub(r"@code(?:\{\.?(\w*)\})?\s*\n(.*?)@endcode",
                  lambda m: f"\n.. code-block:: {'python' if m[1] in ('py', 'python') else 'text'}\n\n"
                  + "\n".join("   " + line for line in m[2].split("\n")) + "\n", body, flags=re.S)
    body = re.sub(r"[@\\]f\[(.*?)[@\\]f\]", lambda m: "\n\n.. math::\n\n   " + " ".join(m[1].split()) + "\n\n", body, flags=re.S)
    body = re.sub(r"[@\\]f\$(.*?)[@\\]f\$", lambda m: f":math:`{' '.join(m[1].split())}`", body, flags=re.S)
    body = re.sub(r"@param(?:\[\w+\])?\s+([\w.,]+)\s*", r"\n:param \1: ", body)
    body = re.sub(r"@returns?\s+", r"\n:returns: ", body)
    body = re.sub(r"@note\s+", "\n**Note:** ", body)
    body = re.sub(r"@(sa|see)\s+", "\n**See also:** ", body)
    body = re.sub(r"@(brief|details|overload|anchor \S+|snippet .*|include .*|defgroup .*|addtogroup .*|ingroup .*|\{|\})\s*", "", body)
    body = re.sub(r"@(ref|cite|c|p|a|b|e|link|endlink)\s+", "", body)
    body = re.sub(r"(?<![\w`&])#(\w{3,})", r"``cv2.\1``", body)
    body = re.sub(r"^ +(?=:param|:returns)", "", body, flags=re.M)
    return body.strip()


class Options(dict):
    """Takes any option of a directive."""
    def __bool__(self):
        return True

    def __getitem__(self, key):
        return lambda value: value


def setup(app):
    from docutils import nodes
    from docutils.parsers.rst import Directive

    class Code(Directive):
        has_content, optional_arguments, final_argument_whitespace, option_spec = True, 1, True, Options()

        def run(self):
            text = "\n".join(self.content)
            return [nodes.literal_block(text, text, language="python")] if text.strip() else []

    class Nothing(Code):
        def run(self):
            return []

    for d in ("plot", "jupyter-execute", "ipython", "testcode", "code-example"):
        app.add_directive(d, Code, override=True)
    for d in ("include", "image", "figure", "minigallery", "raw", "bibliography", "footbibliography", "jupyterlite", "try_examples",
              "inheritance-diagram", "tab-set", "grid", "card", "toctree-filt"):
        app.add_directive(d, Nothing, override=True)
    app.add_config_value("docset_style", "numpy", "env")
    app.connect("autodoc-process-docstring", fix_docstring, priority=100)
    return {"parallel_read_safe": True}


def build(id):
    """Runs in a process of its own, since some of these packages can't share one."""
    warnings.filterwarnings("ignore")
    import shutil

    from sphinx.application import Sphinx

    s = next(s for s in all_sets() if s.id == id)
    src, out = WORK / "src" / s.id, WORK / "out" / s.id
    for d in (src, out):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    pages, alias = write_stubs(s, src)
    (src / "index.rst").write_text("index\n=====\n")
    log = io.StringIO()
    style = ["numpydoc"] if s.style == "numpy" else ["sphinx.ext.napoleon"]
    Sphinx(src, None, out, out / ".doctrees", "json", status=None, warning=log, confoverrides={
        "extensions": ["sphinx.ext.autodoc", "sphinx.ext.autosummary", "sphinx.ext.intersphinx", "sphinx.ext.mathjax", *style, "docset"],
        "docset_style": s.style, "autosummary_generate": False, "numpydoc_show_class_members": False, "default_role": "py:obj",
        "napoleon_google_docstring": s.style != "opencv", "autodoc_typehints_format": "short", "autodoc_preserve_defaults": True,
        "python_use_unqualified_type_names": True, "autoclass_content": "both" if s.style in ("google", "markdown") else "class",
        "suppress_warnings": ["*"], "intersphinx_timeout": 5, "intersphinx_disabled_reftypes": ["std:doc"],
        "intersphinx_mapping": {x.id: (x.site, str(WORK / "index" / f"{x.id}.inv")) for x in all_sets() if not x.find},
    }).build()
    (out / "log.txt").write_text(log.getvalue())
    shutil.rmtree(out / ".doctrees")
    (out / "pages.txt").write_text("".join(f"{n}\t{kind}\t{url}\n" for n, (kind, url) in pages.items())
                                   + "".join(f"{n}\talias\t{kept}\n" for n, kept in alias.items()))
    return s.id, len(pages)


# ---- from a page's HTML to ours: few tags, no styles, nothing that runs

GONE = {"script", "style", "button", "nav", "iframe", "input", "label", "img", "svg", "form", "video", "object", "link", "noscript"}
GONE_CLASSES = {"headerlink", "viewcode-link", "viewcode-back", "toctree-wrapper", "sphx-glr-thumbcontainer", "sidebar", "try_examples_button_container",
                "sd-card", "sd-hide", "sk-global", "sphx-glr-footer", "clearer", "system-message", "backrefs", "copybtn", "prev-next-area"}
SAME = {"p", "ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tr", "th", "td", "caption", "code", "em", "strong", "sub", "sup",
        "blockquote", "br", "hr", "h2", "h3", "h4", "h5", "h6", "details", "summary", "kbd"}
RENAMED = {"tt": "code", "samp": "code", "cite": "em", "var": "em", "b": "strong", "i": "em", "dfn": "em"}
PYTHON = {"default", "python", "python3", "pycon", "pycon3", "ipython", "ipython3", "ipythonconsole"}


class Cleaner:
    def __init__(self, link, anchors):
        self.link, self.anchors = link, anchors

    def inside(self, e):
        return escape(e.text or "", quote=False) + "".join(self.one(c) + escape(c.tail or "", quote=False) for c in e)

    def one(self, e):
        if not isinstance(e.tag, str):
            return ""
        classes = set((e.get("class") or "").split())
        tag = RENAMED.get(e.tag, e.tag)
        if tag in GONE or classes & GONE_CLASSES:
            return ""
        if "math" in classes:
            tex = re.sub(r"^\\[(\[]|\\[)\]]$", "", e.text_content().strip())
            block = tag == "div"
            return f"<{'div' if block else 'span'} data-math>{escape(tex.strip(), quote=False)}</{'div' if block else 'span'}>"
        if tag == "pre" or any(c.startswith("highlight-") for c in classes):
            pre = e if tag == "pre" else next(iter(e.xpath(".//pre")), e)
            lang = next((c[10:] for c in classes if c.startswith("highlight-")), "default")
            text = pre.text_content().strip("\n")
            return f"<pre{' data-py' if lang in PYTHON else ''}>{escape(text, quote=False)}</pre>" if text.strip() else ""
        if "sig-object" in classes:
            # transformers.pipeline has one signature for each of its 30 tasks: three show the pattern.
            return self.signature(e) if len(e.xpath("./preceding-sibling::dt")) < 3 else ""
        if "field-list" in classes:
            return self.fields(e)
        if "rubric" in classes:
            return f"<h3>{self.inside(e)}</h3>"
        if "admonition" in classes or tag == "aside" and "footnote-list" not in classes and "footnote" not in classes:
            title = next(iter(e.xpath("./p[contains(@class, 'admonition-title')]")), None)
            head = self.inside(title).strip() if title is not None else ""
            if title is not None:
                e.remove(title)
            return f"<aside>{f'<strong>{head}</strong>' if head else ''}{self.inside(e)}</aside>"
        if classes & {"citation", "footnote"}:
            label = "".join(e.xpath("./span[contains(@class, 'label')]//text()"))
            for x in e.xpath("./span"):
                e.remove(x)
            return f"<p{self.id(e)}>{escape(label)} {re.sub(r'</?p>', '', self.inside(e))}</p>"
        if tag == "h1":
            return ""
        if tag == "section":
            head = next((c for c in e if c.tag in ("h1", "h2", "h3", "h4", "h5", "h6")), None)
            if head is not None and e.get("id"):
                head.set("id", e.get("id"))
        if tag == "a":
            href = self.link(e.get("href") or "")
            return f'<a href="{escape(href)}">{self.inside(e)}</a>' if href else self.anchor(e) + self.inside(e)
        if tag == "span" and "classifier" in classes:
            return f" <i>{self.inside(e)}</i>"
        if tag == "em" and "xref" in classes:
            tag = "code"
        if tag in SAME:
            span = "".join(f' {k}="{e.get(k)}"' for k in ("colspan", "rowspan", "start") if (e.get(k) or "").isdigit())
            return f"<{tag}{self.id(e, tag[0] == 'h')}{span}>" + ("" if tag in ("br", "hr") else f"{self.inside(e)}</{tag}>")
        return self.anchor(e) + self.inside(e)

    def id(self, e, always=False):
        i = e.get("id")
        return f' id="{escape(i)}"' if i and (always or i in self.anchors) else ""

    def anchor(self, e):
        return f"<a{self.id(e)}></a>" if e.tag != "section" and self.id(e) else ""

    def signature(self, e):
        def part(x):
            classes = set((x.get("class") or "").split())
            if classes & GONE_CLASSES or x.xpath("./span[contains(@class, 'viewcode-link')]"):
                return ""
            text = escape(" ".join(x.text_content().split()), quote=False)
            if "sig-name" in classes:
                return f"<b>{text}</b>"
            if "sig-param" in classes:
                return f"<i>{text}</i>"
            if "property" in classes:
                return f"<em>{text}</em> "
            if x.tag in ("dl", "dd"):
                return (x.text or "").strip() + "".join(part(c) + escape(c.tail or "") for c in x)
            return " → " if "sig-return-icon" in classes else "".join(
                [escape(" ".join((x.text or "").split())), *(part(c) + escape(c.tail or "") for c in x)]) if len(x) else text
        inner = escape(e.text or "") + "".join(part(c) + escape(c.tail or "") for c in e)
        inner = re.sub(r"\s+", " ", inner).replace("( ", "(").replace(", )", ")").replace(" )", ")").strip()
        return f'<dt id="{escape(e.get("id") or "")}" data-sig><code>{inner}</code></dt>'

    def fields(self, e):
        """Parameters, Returns and so on, the same from every kind of docstring."""
        out = []
        for dt, dd in zip(e.findall("dt"), e.findall("dd"), strict=False):
            out.append(f"<h4>{escape(dt.text_content().strip().rstrip(':'))}</h4>")
            items = dd.xpath("./ul/li") or [dd]
            rows = [self.field(li) for li in items]
            out.append(f"<dl>{''.join(rows)}</dl>" if all(rows) else self.inside(dd))
        return "".join(out)

    def field(self, li):
        p = next(iter(li), None)
        if p is None or p.tag != "p" or (p.text or "").strip() or len(p) == 0 or p[0].tag != "strong":
            return ""
        name = self.inside(p[0])
        rest = escape(p[0].tail or "", quote=False) + "".join(self.one(c) + escape(c.tail or "", quote=False) for c in p[1:])
        m = re.match(r"\s*(?:\((.*?)\))?\s*(?:–\s*(.*))?$", rest, re.S)
        if not m:
            return ""
        more = "".join(self.one(c) for c in li[1:])
        kind = re.sub(r"</?em>", "", m[1] or "")
        return f"<dt><strong>{name}</strong>{f' <i>{kind}</i>' if kind else ''}</dt><dd>{f'<p>{m[2]}</p>' if m[2] else ''}{more}</dd>"


# ---- packing

@dataclass
class Page:
    path: str  # after /docs/<set>/
    title: str
    kind: str  # guide, function, class, method, data, module
    parent: str  # what it is listed under
    source: str
    body: object


def words(e):
    return " ".join(e.text_content().split())


def sentence(text, limit=150):
    text = " ".join(text.split())
    m = re.match(r"(.+?[.!?])(?=\s+[A-Z(\[]|$)", text)
    text = m[1] if m else text
    return text if len(text) <= limit else text[: limit - 1].rsplit(" ", 1)[0] + "…"


def from_archive(s):
    """The pages of an official archive in their reading order, by following "next"."""
    from lxml import html

    folder = WORK / "archive" / s.id
    if not folder.exists():
        data = fetch(s.archive, WORK / "archive" / f"{s.id}.{'zip' if s.archive.endswith('zip') else 'tar'}")
        if data.suffix == ".zip":
            zipfile.ZipFile(data).extractall(folder)
        else:
            tarfile.open(data).extractall(folder, filter="data")
    top = next(p.parent for p in sorted(folder.rglob("index.html"), key=lambda p: len(p.parts)))
    files = sorted(str(p.relative_to(top)) for p in top.rglob("*.html") if re.match(s.pages, str(p.relative_to(top))))
    trees, follow = {}, {}
    for f in files:
        t = html.parse(str(top / f), html.HTMLParser(encoding="utf-8")).getroot()
        body = next(iter(t.xpath("//article[contains(@class, 'bd-article')] | //div[@class='body'][@role='main']")), None)
        if body is None or not body.xpath(".//h1"):
            continue
        trees[f] = (t, body)
        nxt = t.xpath("//link[@rel='next']/@href")
        if nxt:
            follow[f] = normpath(join(dirname(f), nxt[0]))
    order, seen = [], set()
    for start in [f for f in files if f in trees and f not in follow.values()] + files:
        while start in trees and start not in seen:
            seen.add(start)
            order.append(start)
            start = follow.get(start)
    first = {"user_guide": 0, "user": 0, "getting_started": 1, "tutorial": 0, "library": 1, "reference": 2 if s is PY else 5, "howto": 3}
    pages, at = [], {}
    for f in sorted(order, key=lambda f: first.get(f.split("/")[0], 4 if s is PY else 3)):
        t, body = trees[f]
        sigs = body.xpath("./section/dl/dt[contains(@class, 'sig-object')]/@id") if s is not PY else []
        base = f.rsplit("/", 1)[-1][:-5]
        api = base.startswith(s.id + ".") and "/routines" not in f and bool(sigs)
        path = base if api else f[:-5]
        title = re.sub(r"\s*[¶#]$", "", words(body.xpath(".//h1")[0])).strip()
        crumbs = [words(x) for x in t.xpath("//ul[contains(@class, 'bd-breadcrumbs')]/li[position() < last()]")] \
            or [words(x) for x in t.xpath("(//div[@class='related'])[1]//li[contains(@class, 'nav-item')]")]
        crumbs = [re.sub(r"\s*»$", "", c) for c in crumbs]
        crumbs = [c for c in crumbs if c and c != title and not re.search(r"Documentation$|^Home$|^Python$", c)]
        parent = crumbs[-1] if crumbs else base.rpartition(".")[0] if api else "Guides"
        kind = "guide"
        if api:
            title = base
            cls = " ".join(body.xpath("./section/dl[1]/@class"))
            kind = "class" if re.search("class|exception", cls) else "method" if re.search("method|property|attribute", cls) else "function"
        pages.append(Page(path, title, kind, parent, s.site + f, body))
        at[f] = path
    return pages, at


def from_build(s):
    import json

    from lxml import html

    out = WORK / "out" / s.id
    pages, at = [], {}
    for i, line in enumerate((out / "pages.txt").read_text().splitlines(), 1):
        name, kind, url = line.split("\t")
        if kind == "alias":
            at[name] = url
            continue
        file = out / f"p{i}.fjson"
        if not file.exists():
            continue
        body = html.fromstring(f"<div>{json.loads(file.read_text())['body']}</div>")
        if not body.xpath(".//dd//*") and kind != "module":
            continue
        pages.append(Page(name, name, kind, name if kind == "module" else name.rpartition(".")[0], url, body))
    pages.sort(key=lambda p: (p.parent.count("."), p.parent.lower(), p.kind != "module", p.title.lower()))
    have = {p.path for p in pages}
    return pages, {n: kept for n, kept in at.items() if kept in have} | {n: n for n in have}


SCHEMA = """
create table shared (dictionary blob);
create table sets (id text primary key, title text, version text, grp text, line text, site text, license text, terms blob, position integer);
create table pages (id integer primary key, set_id text, path text, title text, kind text, parent text, line text, source text, html blob);
create unique index page_path on pages (set_id, path);
create table names (name text, page integer, here integer, kind text, line text);
create index name_page on names (page);
create virtual table words using fts5 (title, body, content='', tokenize="porter unicode61 tokenchars '_'");
"""


def license_of(s):
    if s is PY:
        return "Python Software Foundation License Version 2"
    m = distribution(s.title).metadata
    text = m.get("License-Expression") or next((c.split(" :: ")[-1] for c in m.get_all("Classifier") or [] if c.startswith("License")), "")
    return text or (m.get("License") or "").strip().split("\n")[0][:80]


def license_text(s):
    """Their terms ask for the notice to come with the text."""
    if s is PY:
        import sysconfig
        return (Path(sysconfig.get_path("stdlib")) / "LICENSE.txt").read_text()
    found = [f for f in distribution(s.title).files or [] if re.search(r"licen[cs]e|copying|notice", f.name, re.I) and f.suffix != ".py"
             and ".dist-info" in str(f)]
    # The project's own; wheels also carry those of the libraries inside them.
    top = min((len(f.parts) for f in found), default=0)
    return "\n\n".join(f.locate().read_text(errors="replace") for f in found if len(f.parts) == top)


def dictionary(texts, room=31000):
    """The pieces that come back on the most pages, the best last: zlib then only points at them."""
    counts = Counter()
    for t in random.Random(1).sample(texts, min(3000, len(texts))):
        counts.update(set(re.findall(rb"[^\n]{12,160}", t)))
    out = []
    for piece in sorted((t for t, n in counts.items() if n > 2), key=lambda t: (-(counts[t] - 1) * len(t), t)):
        if len(piece) + 1 > room:
            break
        out.append(piece)
        room -= len(piece) + 1
    return b"\n".join(reversed(out))


def pack(sets):
    loaded = {s.id: (from_archive if s.archive else from_build)(s) for s in sets if s.archive or (WORK / "out" / s.id / "pages.txt").exists()}
    where = {}  # every name: (set, page)
    for s in sets:
        for p in loaded.get(s.id, ([], {}))[0]:
            for i in p.body.xpath(".//dt[contains(@class, 'sig-object')]/@id"):
                where.setdefault(i, (s.id, p.path))
            if p.kind != "guide":
                where.setdefault(p.path, (s.id, p.path))
                where.setdefault(f"module-{p.path}", (s.id, p.path))
        for n, kept in loaded.get(s.id, ([], {}))[1].items():
            where.setdefault(n, (s.id, kept))
    tmp = OUT.with_suffix(".new")
    tmp.unlink(missing_ok=True)
    db = sqlite3.connect(tmp)
    db.executescript("pragma page_size = 512;" + SCHEMA)
    bodies = {}
    for position, s in enumerate(sets):
        if s.id not in loaded:
            continue
        db.execute("insert into sets values (?, ?, ?, ?, ?, ?, ?, ?, ?)", (s.id, s.title, s.version, s.group, s.line, s.site, license_of(s),
                                                                          zlib.compress(license_text(s).encode(), 9), position))
        pages, at = loaded[s.id]
        anchors = {unquote(h.partition("#")[2]) for p in pages for h in p.body.xpath(".//a/@href") if "#" in h}
        for p in pages:
            here = p.source.removeprefix(s.site) if s.archive else p.path + "/"
            cleaner = Cleaner(lambda href, here=here, s=s, at=at: link(href, here, s, at, where, sets, loaded), anchors)
            # Not the examples' code: everybody's has import and print in it.
            text = " ".join(p.body.xpath(".//text()[not(ancestor::pre or ancestor::dt[contains(@class, 'sig-object')])]")).split()
            # A function says at the start what it does. The rest would only make everything match.
            text = " ".join(text if p.kind == "guide" else text[:80])
            sigs = p.body.xpath(".//dt[contains(@class, 'sig-object')]")
            names = []
            for dt in sigs:
                dd = dt.getnext()
                while dd is not None and dd.tag == "dt":
                    dd = dd.getnext()
                first = next((words(x) for x in (dd if dd is not None else []) if x.tag == "p" and words(x)), "")
                kind = re.sub(r"^py | .*$", "", dt.getparent().get("class") or "")
                names.append((dt.get("id"), kind, sentence(first)))
            lead = names[0][2] if names and p.kind != "guide" else sentence(next((words(x) for x in p.body.xpath(".//p") if len(words(x)) > 30), ""))
            body = cleaner.inside(p.body).strip()
            n = len(bodies) + 1
            bodies[n] = ((s.id, p.path, p.title, p.kind, p.parent, lead, p.source.removeprefix(s.site)), body.encode())
            db.execute("insert into words (rowid, title, body) values (?, ?, ?)", (n, re.sub(r"[._]", " ", p.title) + " " + p.title.replace(".", " "), text))
            seen = set()
            if p.kind == "guide":
                db.execute("insert into names values (?, ?, 0, 'guide', null)", (p.title, n))
            for name, kind, line in names:
                if name and name not in seen:
                    seen.add(name)
                    db.execute("insert into names values (?, ?, ?, ?, ?)",
                               (name, n, name != p.path, kind, line if name != p.path else None))
        print(f"  {s.id}: {len(pages)} pages", flush=True)
    # A link to a place that isn't on its page leads to the page; one that stays on its own page goes.
    ids = {f"/docs/{row[0]}/{row[1]}": set(re.findall(rb' id="([^"]*)"', body)) for row, body in bodies.values()}
    for n, (row, body) in bodies.items():
        here = f"/docs/{row[0]}/{row[1]}"

        def place(m, here=here):
            page, frag = m[1].decode(), m[2]
            if frag in ids.get(page or here, ()):
                return m[0]
            return b'<a href="%s">%s</a>' % (m[1], m[3]) if page else m[3]

        bodies[n] = (row, re.sub(rb'<a href="(/docs/[^"#]*|)#([^"]*)">(.*?)</a>', place, body, flags=re.S))
    shared = dictionary([b for _, b in bodies.values()])
    db.execute("insert into shared values (?)", (shared,))
    for n, (row, body) in bodies.items():
        z = zlib.compressobj(9, zlib.DEFLATED, 15, 9, zlib.Z_DEFAULT_STRATEGY, shared)
        db.execute("insert into pages values (?, ?, ?, ?, ?, ?, ?, ?, ?)", (n, *row, z.compress(body) + z.flush()))
    db.commit()
    db.execute("insert into words (words) values ('optimize')")
    db.commit()
    db.execute("vacuum")
    db.close()
    tmp.replace(OUT)


def link(href, here, s, at, where, sets, loaded):
    """Where a link of the original goes on our site; to the official page if we don't have it."""
    url, frag = urldefrag(href)
    frag = unquote(frag)
    if not url:
        return f"#{frag}" if frag else ""
    if re.match(r"(?:https?:)?//", url):
        for x in sets:
            if x.id in loaded and url.startswith(x.site):
                hit = loaded[x.id][1].get(url.removeprefix(x.site)) if x.archive else None
                target = (x.id, hit) if hit else where.get(frag) or where.get(frag.replace("lightning.pytorch.", "pytorch_lightning."))
                if target:
                    return f"/docs/{target[0]}/{target[1]}" + (f"#{frag}" if frag and frag != target[1] else "")
        return url if url.startswith("http") and not frag else f"{url}#{frag}" if url.startswith("http") else ""
    if re.match(r"[a-z][a-z0-9+.-]*:", url):
        return ""
    full = normpath(join(dirname(here), url))
    if s.archive:
        if full in at:
            return f"/docs/{s.id}/{at[full]}" + (f"#{frag}" if frag and frag != at[full] else "")
        return s.site + full + (f"#{frag}" if frag else "")
    target = where.get(frag)
    return f"/docs/{target[0]}/{target[1]}" + (f"#{frag}" if frag != target[1] else "") if target else ""


def main():
    os.environ |= {"NO_ALBUMENTATIONS_UPDATE": "1", "HF_HUB_OFFLINE": "1", "KMP_DUPLICATE_LIB_OK": "TRUE", "MPLBACKEND": "Agg",
                   "TOKENIZERS_PARALLELISM": "false", "TF_CPP_MIN_LOG_LEVEL": "3", "PYTHONPATH": str(ROOT / "dev")}
    sets = all_sets()
    only = set(sys.argv[1:]) or {s.id for s in sets}
    for s in sets:
        if not s.find:
            index(s)
    # The large ones first, so that the last to finish isn't one of them.
    todo = sorted((s.id for s in sets if s.id in only and not s.archive),
                  key=lambda i: ["transformers", "torch", "matplotlib", "scipy", "pyarrow", "polars"].index(i)
                  if i in ("transformers", "torch", "matplotlib", "scipy", "pyarrow", "polars") else 9)
    with ProcessPoolExecutor(max_workers=3, max_tasks_per_child=1) as pool:
        for f in as_completed([pool.submit(build, i) for i in todo]):
            print("built %s: %d pages" % f.result(), flush=True)
    pack(sets)
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
