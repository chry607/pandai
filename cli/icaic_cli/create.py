"""`pandai create task`: a finished problem from a few questions and one table. No code, no settings file.

The table is split at random into the parts every problem has. The judge, the starter, the statement and the two
solutions that set the scale are written from what the table holds; a setter who can program may change any of them.
"""
import contextlib
import io
import json
import re
import shutil
import sys
import textwrap
import unicodedata
from pathlib import Path

EXAMPLE = Path(__file__).resolve().parent / "example.csv"
# How the rows are shared out: students get the first two parts, the judge keeps the others.
PARTS = {"train": .5, "dev": .1, "prevalidation": .1, "validation": .15, "test": .15}
MIN_ROWS = 100
MAX_KINDS = 20      # a column with more different answers than this is not a set of categories

# question, metric for students, higher or lower, explanation for the statement, code
CATEGORY = [
    ("Every row counts the same: the share of right answers", "accuracy", "higher",
     "The share of rows you get right.", "return (p == y).mean()"),
    ("Every kind of answer counts the same, also a rare one", "balanced accuracy", "higher",
     "The share of right answers is worked out for each kind of answer on its own, and the score is the average of those. A rare kind counts as much as a common one.",
     "return np.mean([(p[y == k] == k).mean() for k in np.unique(y)])"),
    ("The weakest kind of answer decides", "worst kind", "higher",
     "The share of right answers is worked out for each kind of answer on its own, and the **lowest** of them is the score.",
     "return min((p[y == k] == k).mean() for k in np.unique(y))"),
]
NUMBER = [
    ("The average distance from the right number", "mean absolute error", "lower",
     "How far your numbers are from the right ones, on average.", "return np.abs(p - y).mean()"),
    ("Large mistakes hurt more than small ones", "root mean squared error", "lower",
     "The root of the average squared mistake, so one large mistake costs more than many small ones.", "return np.sqrt(((p - y) ** 2).mean())"),
    ("Close enough or not: the share within 10% of the right number", "share within 10%", "higher",
     "The share of your numbers that are at most 10% away from the right one.", "return (np.abs(p - y) <= .1 * np.abs(y)).mean()"),
]

GRADER = '''"""The judge of this problem. Students get this file too, so nothing secret belongs in it."""
from pathlib import Path

import numpy as np
import pandas as pd

ANSWER = {answer!r}
KINDS = {kinds!r}      # the answers that exist; None: any number


def load_inputs(inputs_dirs, public_dir):
    return {{"train": pd.read_csv(Path(public_dir) / "train.csv"),
            "splits": {{s: pd.read_csv(Path(d) / "X.csv") for s, d in inputs_dirs.items()}}}}


def run(solution, inputs):
    model = solution.train(inputs["train"].copy())
    return {{s: clean(solution.predict(model, X.copy())) for s, X in inputs["splits"].items()}}


def clean(answers):
    """Plain numbers, or plain text if the answers are words."""
    return np.asarray(list(answers)).astype(str if KINDS and isinstance(KINDS[0], str) else float)


def validate(outputs):
    p = np.asarray(outputs)
    if p.ndim != 1:
        raise ValueError(f"predict() must return one answer per row, got shape {{p.shape}}")
    if KINDS and not np.isin(p, KINDS).all():
        raise ValueError(f"every answer must be one of {{KINDS}}")
    if not KINDS and not np.isfinite(p).all():
        raise ValueError("every answer must be a number")


def score(outputs, labels_dir):
    y = clean(pd.read_csv(Path(labels_dir) / "y.csv")[ANSWER])
    p = np.asarray(outputs)
    if len(p) != len(y):
        raise ValueError(f"expected {{len(y)}} answers, got {{len(p)}}")
    return float(metric(y, p))


def metric(y, p):
    """y: the right answers, p: the student's. {metric}, {direction} is better."""
    {code}
'''

STARTER = '''def train(train):
    """train: a pandas DataFrame with every column, also the answer ({answer!r}). Return any model object."""
    return None


def predict(model, X):
    """X: the same table without the answer. Return one answer per row, in order."""
    # This runs, but it ignores the data: 0 points on the hidden tests. Replace it.
    return [{lazy!r} for _ in range(len(X))]
'''

BASELINE = '''"""Sets 0 points: the best answer that ignores the data."""


def train(train):
    return None


def predict(model, X):
    return [{best!r} for _ in range(len(X))]
'''

REFERENCE = '''"""Sets the top of the scale. This general model is a start: replace it with your own best solution."""
import numpy as np
from sklearn.compose import make_column_selector, make_column_transformer
from sklearn.ensemble import {model}
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OrdinalEncoder

ANSWER = {answer!r}


def train(train):
    words = OrdinalEncoder(handle_unknown="use_encoded_value", unknown_value=np.nan)
    table = make_column_transformer((words, make_column_selector(dtype_exclude="number")), remainder="passthrough")
    return make_pipeline(table, {model}(random_state=0{options})).fit(train.drop(columns=ANSWER), train[ANSWER])


def predict(model, X):
    return model.predict(X)
'''

STATEMENT = '''# {title}

{story}

## What to return
```python
def train(train): ...       # the training table, with the answers; return any model object
def predict(model, X): ...  # the same table without `{answer}`; return one answer per row, in order
```

**The answer** is `{answer}`: {what}.

## Data
Both functions get a pandas DataFrame.

| Column | Holds |
|---|---|
{columns}

`data/public/train.csv` holds the rows to learn from, and `data/public/dev/` some more to test yourself on.
The hidden tests hold rows you have never seen.

## Score
**{Metric}**, {direction} is better. {explanation}

## Limits
{minutes} minutes for the whole run, no internet, one file (`{entry}`) up to 10 MB.
'''

SETTINGS = '''# Made by `pandai create task`. You don't have to change anything here.
id: {id}
title: {title}
metric: {metric}
direction: {direction}
time_limit_s: 900
size_limit_mb: 10
gpu: false
test_visibility: after_date      # students see their test score once a contest with this problem is over
entry: {entry}
'''

README = '''{title}: the files of your problem
==================================

statement.md      What students read. Open it in any text editor and write what you like.
{reference:<18}The solution that sets the top score. It works already. Replace it if you have a better one.

You can leave the rest alone:

{baseline:<18}The answer worth 0 points.
starter/          The file students start from. It runs, but earns 0 points.
grader.py         The judge.
task.yaml         Title and limits.
data/public/      What students get.
data/private/     The hidden tests. Never send these to students.

Next, in the terminal, from the folder that holds this one:

    pandai task test {id}
        checks everything on your computer

    pandai task publish {id}
        checks again, then uploads. Students see nothing yet.

    pandai task data {id} table.csv
        puts another table in, with the same columns
'''


class Oops(Exception):
    """Something the setter can fix, in words they can use."""


def _ask(question, default="", check=lambda v: v):
    while True:
        v = input(f"\n{question}\n> ").strip() or default
        try:
            return check(v)
        except Oops as e:
            print(e)


def _choose(question, options):
    def check(v):
        if not (v.isdigit() and 1 <= int(v) <= len(options)):
            raise Oops(f"Type a number from 1 to {len(options)}.")
        return int(v) - 1
    lines = "\n".join(f"  {i}. {o}" for i, o in enumerate(options, 1))
    return _ask(f"{question} (Enter: 1)\n{lines}", "1", check)


def _slug(title):
    plain = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", plain).strip("-")[:41].strip("-")


def _title(v):
    if len(_slug(v)) < 2:
        raise Oops("Give it a title with a few letters.")
    if (d := Path(_slug(v))).exists():
        raise Oops(f"There is a folder {d}/ here already. Take another title, or move that folder away.")
    return v


def read_table(name):
    import pandas as pd

    path = Path(name.strip().strip("'\"").replace("\\ ", " ")).expanduser()      # as a file dragged into the terminal looks
    if path.suffix.lower() in (".xlsx", ".xls", ".ods", ".numbers"):
        raise Oops("Save the table as CSV first (in Excel: File > Save As > CSV UTF-8), then give that file.")
    if not path.is_file():
        raise Oops(f"There is no file {path}. You can drag the file into this window to fill in its place.")
    t = None
    for encoding in ("utf-8-sig", "cp1252"):      # cp1252: what Excel's plain "CSV" is on Windows
        try:
            with path.open(encoding=encoding) as f:
                head = f.readline()
            t = pd.read_csv(path, sep=max(",;\t", key=head.count), encoding=encoding)      # Excel writes ; in some countries
            break
        except UnicodeDecodeError:
            continue
        except (pd.errors.ParserError, pd.errors.EmptyDataError, ValueError) as e:
            raise Oops(f"This file can't be read as a table: {e}") from None
    if t is None:
        raise Oops("This file can't be read as a table. Save it as CSV UTF-8.")
    t.columns = [str(c).strip() for c in t.columns]
    t = t.dropna(how="all").dropna(axis="columns", how="all")
    if len(t.columns) < 2:
        raise Oops("The table needs at least two columns: something to look at, and the answer.")
    if not t.columns.is_unique:
        raise Oops("Two columns have the same name. Give every column its own.")
    return t


def usable(t, answer):
    """The rows that can be used: with an answer, and each only once (a copy could end up on both sides)."""
    import pandas as pd

    good = t.dropna(subset=[answer])
    good = good.drop_duplicates()
    if pd.api.types.is_numeric_dtype(good[answer]) and is_category(good[answer]):      # True, or 1.0 where cells are empty
        good = good.assign(**{answer: good[answer].astype(int)})
    if len(good) < MIN_ROWS:
        raise Oops(f"Only {len(good)} different rows have an answer; {MIN_ROWS} is the least that can be split up, "
                   "and a few hundred or more give fair scores.")
    if len(good) < len(t):
        print(f"\n{len(t) - len(good)} rows are left out: they have no answer, or are an exact copy of another row.")
    return good


def is_category(column):
    import pandas as pd

    return not pd.api.types.is_numeric_dtype(column) or pd.api.types.is_bool_dtype(column) or \
        (column.nunique() <= MAX_KINDS and (column == column.round()).all())


def check_answer(column):
    if column.nunique() < 2:
        raise Oops("Every row has the same answer, so there is nothing to find out.")
    if is_category(column):
        rare = column.value_counts()
        if len(rare) > MAX_KINDS:
            raise Oops(f"This column holds text with {len(rare)} different values; up to {MAX_KINDS} work. "
                       "If it should hold numbers, look for units or words in its cells.")
        if rare.iloc[-1] < 20:
            raise Oops(f"The answer {rare.index[-1]!r} comes up only {rare.iloc[-1]} times. Each one needs at least 20 rows: "
                       "add some, or merge it with another.")


def split(t, answer, folder):
    """Shares the rows out at random. Nobody can repeat it: the order is not kept anywhere."""
    import numpy as np

    r = np.random.default_rng()
    # Each kind of answer goes to every part in the same measure.
    kinds = t[answer] if is_category(t[answer]) else np.zeros(len(t))
    part = np.empty(len(t), object)
    edges = np.cumsum(list(PARTS.values()))[:-1]
    for k in np.unique(np.asarray(kinds)):
        rows = r.permutation(np.flatnonzero(np.asarray(kinds) == k))
        for name, some in zip(PARTS, np.split(rows, (edges * len(rows)).round().astype(int)), strict=True):
            part[some] = name
    order = r.permutation(len(t))
    t, part = t.iloc[order], part[order]
    data = folder / "data"
    shutil.rmtree(data, ignore_errors=True)
    for name in PARTS:
        rows = t[part == name]
        if name == "train":
            data.joinpath("public").mkdir(parents=True)
            rows.to_csv(data / "public" / "train.csv", index=False)
            continue
        where = data / ("public/dev" if name == "dev" else f"private/{name}")
        (where / "inputs").mkdir(parents=True)
        (where / "labels").mkdir()
        rows.drop(columns=answer).to_csv(where / "inputs" / "X.csv", index=False)
        rows[[answer]].to_csv(where / "labels" / "y.csv", index=False)


def _write(path, source, title):
    """solution.py, or the same as a notebook."""
    if path.suffix == ".ipynb":
        cells = [{"cell_type": "markdown", "id": "about", "metadata": {}, "source": f"# {title}"}]
        cells += [{"cell_type": "code", "id": f"c{i}", "metadata": {}, "execution_count": None, "outputs": [], "source": c.strip("\n")}
                  for i, c in enumerate(re.split(r"\n\n\n", source))]
        source = json.dumps({"cells": cells, "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"}},
                             "nbformat": 4, "nbformat_minor": 5}, indent=1, ensure_ascii=False)
    path.write_text(source, encoding="utf-8")


def _plain(v):
    return v.item() if hasattr(v, "item") else v


def _lazy(y, code, direction):
    """(best, worst): of the answers that are the same for every row."""
    import numpy as np

    options = [_plain(v) for v in (np.unique(y) if is_category(y) else [y.median(), y.mean(), 0.0, *y.quantile([.1, .25, .75, .9])])]
    scope = {"np": np}
    exec("def metric(y, p):\n    " + code, scope)      # one of the lines above
    y = np.asarray(y)
    ranked = sorted(options, key=lambda v: scope["metric"](y, np.full(len(y), v)), reverse=direction == "higher")
    return ranked[0], ranked[-1]


def make(folder, title, story, t, answer, metric, ext):
    """Writes the whole folder from the answers to the questions."""
    category = is_category(t[answer])
    _, metric, direction, explanation, code = (CATEGORY if category else NUMBER)[metric]
    kinds = [_plain(v) for v in sorted(t[answer].unique())] if category else None
    folder.mkdir()
    (folder / "starter").mkdir()
    split(t, answer, folder)
    best, worst = _lazy(t[answer], code, direction)
    entry = f"solution.{ext}"

    def column(name):
        c = t[name]
        if is_category(c):
            values = sorted(c.dropna().unique().tolist(), key=str)
            text = f"{', '.join(map(str, values[:6]))}" + (", …" if len(values) > 6 else "")
        else:
            text = f"numbers from {c.min():g} to {c.max():g}"
        return f"| `{name}` | {text}{'; some are missing' if c.isna().any() else ''} |".replace("\n", " ")
    model = "HistGradientBoostingClassifier" if category else "HistGradientBoostingRegressor"
    options = ', class_weight="balanced"' if metric in ("balanced accuracy", "worst kind") else ', loss="absolute_error"' if metric == "mean absolute error" else ""
    (folder / "grader.py").write_text(GRADER.format(answer=answer, kinds=kinds, metric=metric, direction=direction, code=code), encoding="utf-8")
    _write(folder / "starter" / entry, STARTER.format(answer=answer, lazy=worst), title)
    _write(folder / f"baseline.{ext}", BASELINE.format(best=best), "Baseline")
    _write(folder / f"reference.{ext}", REFERENCE.format(answer=answer, model=model, options=options), "Reference")
    what = "one of " + ", ".join(f"`{k}`" for k in kinds) if kinds else "a number"
    (folder / "statement.md").write_text(STATEMENT.format(
        title=title, story=story, answer=answer, what=what, columns="\n".join(column(c) for c in t.columns if c != answer),
        Metric=metric[0].upper() + metric[1:], direction=direction, explanation=explanation, minutes=15, entry=entry), encoding="utf-8")
    (folder / "task.yaml").write_text(SETTINGS.format(
        id=folder.name, title=json.dumps(title, ensure_ascii=False), metric=json.dumps(metric), direction=direction, entry=entry), encoding="utf-8")
    (folder / "READ ME FIRST.txt").write_text(README.format(title=title, id=folder.name, baseline=f"baseline.{ext}", reference=f"reference.{ext}"), encoding="utf-8")


def _needs_packages():
    try:
        import pandas  # noqa: F401
        import sklearn  # noqa: F401
    except ImportError:
        sys.exit("This needs the contest's packages. Install pandai again with the line from the website "
                 "(Setting problems and contests > Set up your computer): the one with pandai[contest].")


def _check(folder):
    """The checks of `pandai task test`, told in full only if something is wrong."""
    from icaic_cli import coach

    with contextlib.redirect_stdout(io.StringIO()) as told:
        ok = coach.check(folder)
    if ok:
        print("Checked: the judge works, the reference beats the baseline on every hidden test, and the starter runs.")
    else:
        print(told.getvalue())
    return ok


def create(a):
    _needs_packages()
    print(textwrap.dedent("""\
        This makes a problem from a table: students get some rows with the answer, and must find the
        answer for rows they have never seen. Seven short questions; press Enter to take what is suggested.
        You can change everything later. For anything but a table (pictures, sound, games), see `pandai task new`."""))
    title = _title(a.title) if a.title else _ask("1. What is the problem called?", check=_title)
    story = _ask("2. What is it about? One or two sentences for the students.", "Find the pattern in the table and fill in the missing answers.")
    t = _ask("3. Where is your table? Type the CSV file's place, or drag the file into this window.\n"
             "   One row per example, column names in the first row. (Enter: an example table, to try this out)",
             str(EXAMPLE), read_table)
    names = list(t.columns)

    def column(v):
        c = names[int(v) - 1] if v.isdigit() and 1 <= int(v) <= len(names) and v not in names else v
        if c not in names:
            raise Oops("Type the column's name or its number in the list.")
        check_answer(usable(t, c)[c])
        return c
    listed = "\n".join(f"  {i}. {c}" for i, c in enumerate(names, 1))
    answer = _ask(f"4. Which column is the answer students must find? (Enter: {len(names)})\n{listed}", str(len(names)), column)
    t = usable(t, answer)
    category = is_category(t[answer])
    print(f"\n`{answer}` holds " + ("one of " + ", ".join(map(str, sorted(t[answer].unique()))) if category else "numbers") + ".")
    metric = _choose("5. How should answers be scored?", [m[0] for m in (CATEGORY if category else NUMBER)])
    ext = ("py", "ipynb")[_choose("6. What do students hand in?", ["A Python file (solution.py)", "A notebook (solution.ipynb)"])]
    folder = Path(_slug(title))
    left = [c for c in names if c != answer]
    drop = _ask("7. Columns students must NOT see, such as names, row numbers or anything only known afterwards?\n"
                f"   Names or numbers, separated by commas. (Enter: none)\n{listed}", "", lambda v: _columns(v, names, left))
    make(folder, title, story, t.drop(columns=drop), answer, metric, ext)
    print(f"\nMade the folder {folder}/. Checking it ...\n")
    if _check(folder):
        print(f"\nYour problem is ready. Open {folder / 'READ ME FIRST.txt'} to see what each file is, or upload it now:\n"
              f"\n    pandai task publish {folder}\n")


def _columns(v, names, allowed):
    out = [names[int(c) - 1] if c.isdigit() and 1 <= int(c) <= len(names) and c not in names else c
           for c in (x.strip() for x in v.split(",")) if c]
    if wrong := [c for c in out if c not in allowed]:
        raise Oops(f"Not possible: {', '.join(wrong)}.")
    if len(set(out)) == len(allowed):
        raise Oops("Then nothing is left for students to look at.")
    return out


def data(a):
    """Another table for a problem made by create()."""
    _needs_packages()
    import pandas as pd

    folder = Path(a.folder).resolve()
    try:
        old = pd.read_csv(folder / "data" / "public" / "train.csv")
        answer = pd.read_csv(folder / "data" / "public" / "dev" / "labels" / "y.csv").columns[0]
    except (FileNotFoundError, IndexError):
        sys.exit(f"{a.folder} is not a problem made by `pandai create task`, so its data can't be replaced this way.")
    try:
        t = read_table(a.table)
        if missing := [c for c in old.columns if c not in t.columns]:
            raise Oops(f"The new table has no column {', '.join(missing)}. For other columns, make a new problem.")
        t = usable(t[list(old.columns)], answer)
        check_answer(t[answer])
        if is_category(t[answer]) != is_category(old[answer]) or \
                (is_category(old[answer]) and set(t[answer].astype(str)) != set(old[answer].astype(str))):
            raise Oops(f"The answers in {answer} are of another kind than before. For that, make a new problem.")
    except Oops as e:
        sys.exit(str(e))
    split(t, answer, folder)
    print("The new table is in. Checking it ...\n")
    if not _check(folder):
        sys.exit(1)
