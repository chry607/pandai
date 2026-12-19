"""Harness + verdicts + package checks, run locally against tasks/tabular-demo.

Generate the task data first: python tasks/generators/tabular_demo.py
"""
import json
import shutil
import textwrap
from pathlib import Path

import numpy as np
import pytest

from grader import local, taskpkg
from grader.sandbox import outputs_io

TASK = Path(__file__).resolve().parents[2] / "tasks" / "tabular-demo"
QUICK = "from sklearn.linear_model import LogisticRegression\nF=[f'x{i}' for i in range(1,7)]\n"
GOOD = QUICK + "def train(t): return LogisticRegression().fit(t[F], t['target'])\n" \
               "def predict(m, X): return m.predict(X[F])\n"

pytestmark = pytest.mark.skipif(not (TASK / "data").exists(), reason="run tasks/generators/tabular_demo.py")


def grade(tmp_path, source, **kw):
    sol = tmp_path / "solution.py"
    sol.write_text(textwrap.dedent(source))
    return local.run(TASK, sol, **kw)


def test_good_solution_is_ok_on_every_split(tmp_path):
    j = grade(tmp_path, GOOD)
    assert j.verdict == "OK", j.error
    assert set(j.splits) == set(taskpkg.SPLITS)
    assert all(0.5 < r["raw"] < 0.6 for r in j.splits.values())


@pytest.mark.parametrize("name, source, verdict", [
    ("starter", (TASK / "starter" / "solution.py").read_text(), "RE"),
    ("exception", GOOD.replace("return m.predict", "1/0; return m.predict"), "RE"),
    ("syntax error", "def train(:\n", "RE"),
    ("missing entry point", QUICK + "def train(t): return None\n", "PE"),
    ("missing package", "import tensorflow\n" + GOOD, "PE"),
    ("wrong shape", GOOD.replace("m.predict(X[F])", "m.predict(X[F]).reshape(-1, 1)"), "PE"),
    ("NaN", GOOD.replace("m.predict(X[F])", "m.predict(X[F]) * float('nan')"), "PE"),
    ("wrong length", GOOD.replace("m.predict(X[F])", "m.predict(X[F])[:-1]"), "PE"),
    ("object array", GOOD.replace("m.predict(X[F])", "__import__('numpy').array([{}]*len(X), dtype=object)"), "PE"),
    ("infinite loop", "def train(t):\n    while True: pass\n", "TLE"),
    ("forged OK without outputs", """
        import os, sys, json
        def train(t):
            out = sys.argv[sys.argv.index('--out') + 1]
            open(out + '/result.json', 'w').write(json.dumps({'status': 'ok'}))
            os._exit(0)
        """, "PE"),
    ("forged Crash", """
        import os, sys, json
        def train(t):
            out = sys.argv[sys.argv.index('--out') + 1]
            open(out + '/result.json', 'w').write(json.dumps({'status': 'crash'}))
            os._exit(0)
        """, "RE"),
    ("hard exit", "import os\ndef train(t): os._exit(3)\n", "RE"),
])
def test_bad_solutions_get_the_right_verdict(tmp_path, name, source, verdict):
    j = grade(tmp_path, source, time_limit=3)
    assert j.verdict == verdict, (name, j.verdict, j.error)


def test_notebook_entry_skips_magics_and_names_the_cell(tmp_path):
    task = tmp_path / "tabular-demo"
    shutil.copytree(TASK, task, ignore=shutil.ignore_patterns("__pycache__"))
    (task / "task.yaml").write_text((task / "task.yaml").read_text().replace("solution.py", "solution.ipynb"))
    cells = ["%pip install nothing\n!ls\n" + QUICK,
             "%%bash\necho skipped\n",
             "def train(t): return LogisticRegression().fit(t[F], t['target'])\n",
             "def predict(m, X):\n    return m.predict(X[F])\n"]
    nb = {"cells": [{"cell_type": "markdown", "source": "# notes"}]
          + [{"cell_type": "code", "source": c} for c in cells]}
    (tmp_path / "solution.ipynb").write_text(json.dumps(nb))
    j = local.run(task, tmp_path / "solution.ipynb")
    assert j.verdict == "OK", j.error
    assert len(j.skipped) == 3

    nb["cells"][3]["source"] = "def train(t):\n    raise ValueError('boom')\n"
    (tmp_path / "solution.ipynb").write_text(json.dumps(nb))
    j = local.run(task, tmp_path / "solution.ipynb")
    assert j.verdict == "RE" and 'solution.ipynb:cell 3", line 2' in j.traceback


def test_package_checks(tmp_path):
    assert taskpkg.check_package(TASK) == []
    task = tmp_path / "tabular-demo"
    shutil.copytree(TASK, task)
    v = taskpkg.version(task)
    shutil.copy(task / "data/private/test/labels/y.csv", task / "data/public/leak.csv")
    (task / "make_data.py").write_text("SEED = 1\n")
    problems = taskpkg.check_package(task)
    assert any("leak.csv is identical to hidden file" in p for p in problems)
    assert any("make_data.py" in p for p in problems)
    assert taskpkg.version(task) != v


def test_outputs_io_refuses_pickles(tmp_path):
    np.save(tmp_path / "x.npy", np.array([{"a": 1}], dtype=object), allow_pickle=True)
    shutil.move(tmp_path / "x.npy", tmp_path / "split.npz")
    with pytest.raises(Exception):
        outputs_io.load(tmp_path / "split.npz")
    np.savez(tmp_path / "ok.npz", outputs=np.array([{"a": 1}], dtype=object))
    with pytest.raises(ValueError):
        outputs_io.load(tmp_path / "ok.npz")
