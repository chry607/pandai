"""Harness + verdicts + package checks, run locally against tasks/tabular-demo."""
import json
import re
import shutil
import subprocess
import sys
import textwrap
import zipfile

import numpy as np
import pytest

from grader import image, kit, local, taskpkg, verdicts
from grader.sandbox import outputs_io
from grader.tests import TASK, TASKS, needs_data
from grader.tests.evil import CASES, GOOD, QUICK

LABELS = {s: TASK / "data" / "private" / s / "labels" for s in taskpkg.SPLITS}

pytestmark = needs_data


def grade(tmp_path, source, task=TASK, **kw):
    sol = tmp_path / "solution.py"
    sol.write_text(textwrap.dedent(source))
    return local.run(task, sol, **kw)


def test_good_solution_is_ok_on_every_split(tmp_path):
    j = grade(tmp_path, GOOD)
    assert j.verdict == "OK", j.error
    assert set(j.splits) == set(taskpkg.SPLITS)
    assert all(0.5 < r["raw"] < 0.6 for r in j.splits.values())


def test_starter_runs_but_earns_nothing(tmp_path):
    j, base = grade(tmp_path, (TASK / "starter" / "solution.py").read_text()), grade(tmp_path, (TASK / "baseline.py").read_text())
    assert j.verdict == "OK" and all(j.splits[s]["raw"] <= base.splits[s]["raw"] for s in taskpkg.SPLITS)


@pytest.mark.parametrize("name", [n for n, c in CASES.items() if not c.modal_only])
def test_bad_solutions_get_the_right_verdict(tmp_path, name):
    j = grade(tmp_path, CASES[name].source, TASKS / CASES[name].task, time_limit=min(CASES[name].time_limit_s, 20))
    assert j.verdict == CASES[name].verdict, (name, j.verdict, j.error)


def test_only_contest_packages_can_be_imported(tmp_path, monkeypatch):
    """pytest and iniconfig are installed here but not on the list; threadpoolctl comes with scikit-learn."""
    monkeypatch.setenv("MPLBACKEND", "module://matplotlib_inline.backend_inline")  # as in a notebook
    (tmp_path / "iniconfig.py").write_text("MINE = True\n")  # a file of one's own is found, whatever its name
    (tmp_path / "solution.py").write_text(textwrap.dedent("""
        import importlib.util, os
        from importlib import metadata
        import threadpoolctl
        import iniconfig
        assert iniconfig.MINE
        assert os.environ["MPLBACKEND"] == "Agg"
        # how libraries look for optional extras: they must not find any either
        assert importlib.util.find_spec("pytest") is None
        assert "pytest" not in {d.name for d in metadata.distributions()}
        """) + GOOD)
    assert (j := local.run(TASK, tmp_path)).verdict == "OK", j.error
    j = grade(tmp_path, "import pytest\n" + GOOD)
    assert j.verdict == "PE" and "isn't a contest package" in j.error, j.error


def test_pytorch_and_lightgbm_in_one_solution(tmp_path):
    """On a Mac this crashed until they shared one threading library (harness.share_openmp)."""
    j = grade(tmp_path, """
        import lightgbm, torch
        from sklearn.linear_model import LogisticRegression
        F = [f'x{i}' for i in range(1, 7)]
        def train(t):
            net = torch.nn.Sequential(torch.nn.Linear(6, 256), torch.nn.ReLU(), torch.nn.Linear(256, 1))
            for _ in range(20):
                net(torch.rand(3000, 6)).square().mean().backward()
            return lightgbm.LGBMClassifier(n_estimators=5, verbose=-1).fit(t[F], t['target'])
        def predict(m, X): return m.predict(X[F])
        """, time_limit=60)
    assert j.verdict == "OK", (j.verdict, j.error)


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


# --- practice: hidden inputs on the student's machine, outputs back to the judge ----------

def copy_inputs(tmp_path, splits):
    out = {s: tmp_path / "inputs" / s for s in splits}
    for s, folder in out.items():
        shutil.copytree(TASK / "data" / "private" / s / "inputs", folder)
    return out


def test_hidden_inputs_are_gone_before_the_solution_starts(tmp_path):
    splits = copy_inputs(tmp_path, ["prevalidation", "validation"])
    (tmp_path / "solution.py").write_text(
        f"import os\nassert not any(files for _, _, files in os.walk({str(tmp_path / 'inputs')!r}))\n" + GOOD)
    run = local.run_harness(TASK / "grader.py", tmp_path / "solution.py", TASK / "data" / "public", splits,
                            tmp_path / "out", delete_inputs=True)
    verdict, result = verdicts.classify(run)
    assert verdict == "OK", result
    assert not any(f.exists() for f in splits.values())


def test_a_grader_that_reads_hidden_files_late_fails_locally(tmp_path):
    """It would work on Modal, where the files stay, and break every practice run."""
    task = tmp_path / "tabular-demo"
    shutil.copytree(TASK, task)
    src = (task / "grader.py").read_text()
    lazy = src.replace('pd.read_csv(Path(d) / "X.csv") for s, d', 'Path(d) / "X.csv" for s, d')
    lazy = lazy.replace("X.copy()", "pd.read_csv(X)")
    assert lazy.count("Path(d)") == 1 and "read_csv(X)" in lazy
    (task / "grader.py").write_text(lazy)
    (tmp_path / "solution.py").write_text(GOOD)
    j = local.run(task, tmp_path / "solution.py")
    assert j.verdict == "RE" and "FileNotFoundError" in j.error


def test_practice_upload_scores_like_a_graded_run(tmp_path):
    splits = ["prevalidation", "validation"]
    (tmp_path / "solution.py").write_text(GOOD)
    graded = local.run(TASK, tmp_path / "solution.py")
    local.run_harness(TASK / "grader.py", tmp_path / "solution.py", TASK / "data" / "public",
                      copy_inputs(tmp_path, splits), tmp_path / "out", delete_inputs=True)
    a = outputs_io.pack(tmp_path / "out" / "outputs", splits, tmp_path / "a.zip")
    b = outputs_io.pack(tmp_path / "out" / "outputs", splits, tmp_path / "b.zip")
    assert a.read_bytes() == b.read_bytes()  # equal outputs, equal file: "already submitted" works
    j = verdicts.judge_upload(a, TASK / "grader.py", {s: LABELS[s] for s in splits})
    assert j.verdict == "OK"
    assert j.splits == {s: graded.splits[s] for s in splits}
    # Test scores became visible after these inputs were downloaded: the rest still counts.
    assert verdicts.judge_upload(a, TASK / "grader.py", LABELS).splits == j.splits


@pytest.mark.parametrize("case", ["not a zip", "missing split", "pickle", "bomb", "path tricks"])
def test_forged_uploads_are_refused(tmp_path, case):
    z = tmp_path / "p.zip"
    good = json.dumps([0] * 100)
    if case == "not a zip":
        z.write_bytes(b"hello")
    else:
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as out:
            if case == "missing split":
                out.writestr("test.json", good)
            elif case == "pickle":
                np.savez(tmp_path / "x.npz", outputs=np.array([{"a": 1}], dtype=object))
                out.write(tmp_path / "x.npz", "prevalidation.npz")
            elif case == "bomb":
                with out.open("prevalidation.json", "w") as f:
                    for _ in range(201):
                        f.write(b" " * 2**20)
            elif case == "path tricks":
                out.writestr("../prevalidation.json", good)
                out.writestr("/prevalidation.json", good)
                out.writestr("x/prevalidation.json", good)
    j = verdicts.judge_upload(z, TASK / "grader.py", {"prevalidation": LABELS["prevalidation"]})
    assert j.verdict == "PE" and j.error
    assert sorted(p.name for p in tmp_path.iterdir()) in (["p.zip"], ["p.zip", "x.npz"])  # nothing escaped


# --- packages and kits --------------------------------------------------------------------

def test_package_checks(tmp_path):
    assert taskpkg.check_package(TASK) == []
    task = tmp_path / "tabular-demo"
    shutil.copytree(TASK, task)
    v = taskpkg.version(task)
    shutil.copy(task / "data/private/test/labels/y.csv", task / "data/public/leak.csv")
    (task / "data/public/make_data.py").write_text("SEED = 1\n")  # inside the package: would be published
    problems = taskpkg.check_package(task)
    assert any("leak.csv is identical to hidden file" in p for p in problems)
    assert any("make_data.py" in p for p in problems)
    assert taskpkg.version(task) != v


def test_kit_holds_nothing_hidden_and_checks_a_solution(tmp_path):
    folder = kit.build_kit(TASK, tmp_path / "tabular-demo", "0" * 16)
    hidden = {taskpkg._digest(p) for p in taskpkg.files(TASK / "data" / "private")}
    assert not hidden & {taskpkg._digest(p) for p in taskpkg.files(folder)}
    nb = json.loads((folder / "tabular-demo.ipynb").read_text())
    assert "".join(nb["cells"][0]["source"]) == (TASK / "statement.md").read_text()
    with zipfile.ZipFile(kit.zip_kit(folder, tmp_path / "kit.zip")) as z:
        z.extractall(tmp_path / "unzipped")
    unzipped = tmp_path / "unzipped" / "tabular-demo"
    (unzipped / "solution.py").write_text(GOOD)
    pins = unzipped / ".icaic" / "requirements-contest.txt"
    assert pins.read_text().split() == image.PINS
    pins.write_text(re.sub(r"numpy==\S+", "numpy==1.0", pins.read_text()))
    r = subprocess.run([sys.executable, "check.py"], cwd=unzipped, capture_output=True, text=True)
    assert r.returncode == 0 and "verdict: OK" in r.stdout, r.stdout + r.stderr
    assert "numpy 1.0 (here " in r.stderr  # another version than the judge's


def test_outputs_io_refuses_pickles(tmp_path):
    np.save(tmp_path / "x.npy", np.array([{"a": 1}], dtype=object), allow_pickle=True)
    shutil.move(tmp_path / "x.npy", tmp_path / "split.npz")
    with pytest.raises((ValueError, zipfile.BadZipFile)):
        outputs_io.load(tmp_path / "split.npz")
    np.savez(tmp_path / "ok.npz", outputs=np.array([{"a": 1}], dtype=object))
    with pytest.raises(ValueError):
        outputs_io.load(tmp_path / "ok.npz")
