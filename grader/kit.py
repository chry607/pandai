"""Build the student kit: everything public about a task, and nothing else.

    <task>/
      <task>.ipynb  the statement with a cell that runs check.py
      statement.md  solution.py|ipynb (starter)  check.py
      .icaic/  harness.py  outputs_io.py  grader.py  task.yaml  manifest.json  requirements-contest.txt
      data/public/
"""
import json
import shutil
import zipfile
from pathlib import Path

from grader import image, taskpkg

GRADER_DIR = Path(__file__).resolve().parent


def statement_notebook(statement: str) -> dict:
    """The statement as a notebook, with the local check one cell away (as in the contest)."""
    def cell(kind, i, text):
        extra = {"execution_count": None, "outputs": []} if kind == "code" else {}
        return {"cell_type": kind, "id": f"cell-{i}", "metadata": {}, "source": text.splitlines(True)} | extra
    return {"nbformat": 4, "nbformat_minor": 5,
            "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3", "language": "python"}},
            "cells": [cell("markdown", 0, statement),
                      cell("markdown", 1, "## Local testing\n\nRuns your solution on the public dev split, "
                                          "with the judge's own harness."),
                      cell("code", 2, "!python check.py")]}


def build_kit(task_dir, out_dir, version) -> Path:
    task_dir, out = Path(task_dir), Path(out_dir)
    spec = taskpkg.load_spec(task_dir)
    if out.exists():
        shutil.rmtree(out)
    hidden = out / ".icaic"
    hidden.mkdir(parents=True)

    shutil.copy(task_dir / "statement.md", out / "statement.md")
    (out / f"{spec.id}.ipynb").write_text(
        json.dumps(statement_notebook((task_dir / "statement.md").read_text()), indent=1))
    shutil.copytree(task_dir / "starter", out, dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns(*taskpkg.IGNORED))
    shutil.copy(GRADER_DIR / "kit_check.py", out / "check.py")
    for f in ("harness.py", "outputs_io.py"):
        shutil.copy(GRADER_DIR / "sandbox" / f, hidden / f)
    shutil.copy(task_dir / "grader.py", hidden / "grader.py")
    shutil.copy(task_dir / "task.yaml", hidden / "task.yaml")
    hidden.joinpath("requirements-contest.txt").write_text(
        "\n".join(image.PINS) + "\n")
    hidden.joinpath("manifest.json").write_text(json.dumps({
        "task": spec.id, "version": version, "entry": spec.entry, "metric": spec.metric,
        "direction": spec.direction, "time_limit_s": spec.time_limit_s, "gpu": spec.gpu,
        "interactive": spec.interactive,
    }, indent=1))
    shutil.copytree(task_dir / "data" / "public", out / "data" / "public",
                    ignore=shutil.ignore_patterns(*taskpkg.IGNORED))

    leaked = [p for p in out.rglob("*") if "private" in p.relative_to(out).parts]
    if leaked:
        raise RuntimeError(f"kit contains private files: {leaked}")
    return out


def zip_kit(kit_dir, zip_path) -> Path:
    """The kit as one download, inside a folder named after the task."""
    kit_dir = Path(kit_dir)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as z:
        for p in sorted(kit_dir.rglob("*")):
            if p.is_file():
                z.write(p, f"{kit_dir.name}/{p.relative_to(kit_dir).as_posix()}")
    return Path(zip_path)
