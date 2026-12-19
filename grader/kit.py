"""Build the student kit: everything public about a task, and nothing else.

    <task>/
      statement.md  solution.py|ipynb (starter)  check.py
      .icaic/  harness.py  outputs_io.py  grader.py  task.yaml  manifest.json  requirements-contest.txt
      data/public/
"""
import json
import shutil
from pathlib import Path

from grader import image, taskpkg

GRADER_DIR = Path(__file__).resolve().parent


def build_kit(task_dir, out_dir, version) -> Path:
    task_dir, out = Path(task_dir), Path(out_dir)
    spec = taskpkg.load_spec(task_dir)
    if out.exists():
        shutil.rmtree(out)
    hidden = out / ".icaic"
    hidden.mkdir(parents=True)

    shutil.copy(task_dir / "statement.md", out / "statement.md")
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
    }, indent=1))
    shutil.copytree(task_dir / "data" / "public", out / "data" / "public",
                    ignore=shutil.ignore_patterns(*taskpkg.IGNORED))

    leaked = [p for p in out.rglob("*") if "private" in p.relative_to(out).parts]
    if leaked:
        raise RuntimeError(f"kit contains private files: {leaked}")
    return out
