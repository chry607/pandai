"""Runs ONE submission against a task's grader.py. The same file runs inside the Modal
sandbox, in grader.local and in a student's check.py, so local and graded behaviour match.

    python -I harness.py --grader grader.py --entry solution.py|solution.ipynb \
        --public data/public --split validation=/path/inputs [--split ...] \
        --out out/ [--time-limit 900] [--delete-inputs]

Writes out/result.json and out/outputs/<split>.{npz,json}. result.json is UNTRUSTED: the
student's code runs in this process and could overwrite it, so the judge outside never
lets it claim anything better than what the outputs themselves prove.

--delete-inputs is for practice on a student's machine, where the caller passes a temporary copy
of the hidden inputs: the grader reads them, then the files are deleted, and only then does the
student's code start.

Stdlib + numpy only. Also runs on Windows (no time limit or memory figure there).
"""
import argparse
import importlib.util
import json
import os
import shutil
import signal
import sys
import time
import traceback
import types
from pathlib import Path

try:
    import resource
except ImportError:  # Windows
    resource = None

START = time.monotonic()
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import outputs_io  # noqa: E402


class TimeLimitExceeded(BaseException):
    """BaseException, so a student's `except Exception` does not swallow it."""


class PresentationError(Exception):
    """The submission's interface or output is malformed (verdict PE)."""


def _alarm(signum, frame):
    raise TimeLimitExceeded()


def set_alarm(seconds):
    """Raise TimeLimitExceeded after this many seconds; 0 cancels. Windows has no such timer."""
    if hasattr(signal, "setitimer"):
        signal.signal(signal.SIGALRM, _alarm)
        signal.setitimer(signal.ITIMER_REAL, seconds)


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def load_notebook(path):
    """Code cells, in order, executed into one module named `solution`.
    `%`/`!` lines and `%%` cells are skipped (no Jupyter in the image)."""
    nb = json.loads(Path(path).read_text())
    module = types.ModuleType("solution")
    module.__file__ = str(path)
    sys.modules["solution"] = module
    skipped = []
    cells = [c for c in nb.get("cells", []) if c.get("cell_type") == "code"]
    for n, cell in enumerate(cells, start=1):
        src = cell.get("source", "")
        src = "".join(src) if isinstance(src, list) else src
        if src.lstrip().startswith("%%"):
            skipped.append(f"cell {n}: whole cell ({src.lstrip().splitlines()[0]})")
            continue
        lines = []
        for i, line in enumerate(src.splitlines(), start=1):
            if line.lstrip().startswith(("%", "!")):
                skipped.append(f"cell {n} line {i}: {line.strip()}")
                lines.append("")  # keep line numbers stable for tracebacks
            else:
                lines.append(line)
        exec(compile("\n".join(lines), f"solution.ipynb:cell {n}", "exec"), module.__dict__)
    return module, skipped


def load_entry(path):
    path = Path(path)
    sys.path.insert(1, str(path.parent))  # helper files next to the entry; harness dir stays first
    if path.suffix == ".ipynb":
        return load_notebook(path)
    return load_module("solution", path), []


def peak_rss_mb():
    if resource is None:
        return None
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return round(rss / 2**20 if sys.platform == "darwin" else rss / 2**10, 1)  # bytes on macOS, KiB on Linux


def is_missing_entry_point(exc, solution):
    return isinstance(exc, AttributeError) and getattr(exc, "obj", None) is solution


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--grader", required=True)
    ap.add_argument("--entry", required=True)
    ap.add_argument("--public", required=True)
    ap.add_argument("--split", action="append", default=[], help="name=inputs_dir")
    ap.add_argument("--out", required=True)
    ap.add_argument("--time-limit", type=float, default=0, help="seconds; 0 = none")
    ap.add_argument("--delete-inputs", action="store_true",
                    help="delete every --split folder once the grader has read it")
    args = ap.parse_args()

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    splits = dict(s.split("=", 1) for s in args.split)
    result = {"status": "re", "error": None, "traceback": None, "skipped": []}

    if args.time_limit:
        set_alarm(max(0.01, args.time_limit - (time.monotonic() - START)))
    os.environ.setdefault("MPLBACKEND", "Agg")
    stage = "grader"
    try:
        grader = load_module("task_grader", args.grader)
        inputs = grader.load_inputs({k: Path(v) for k, v in splits.items()}, Path(args.public))
        if args.delete_inputs:
            for folder in splits.values():
                shutil.rmtree(folder, ignore_errors=True)  # the caller deletes what is left

        stage = "entry"
        try:
            solution, result["skipped"] = load_entry(args.entry)
        except ImportError as exc:
            raise PresentationError(f"import failed: {exc}") from exc

        stage = "run"
        try:
            outputs = grader.run(solution, inputs)
        except ImportError as exc:
            raise PresentationError(f"import failed: {exc}") from exc
        except AttributeError as exc:
            if is_missing_entry_point(exc, solution):
                raise PresentationError(f"missing entry point: {exc.name}") from exc
            raise
        set_alarm(0)

        stage = "validate"
        if not isinstance(outputs, dict) or set(outputs) != set(splits):
            raise PresentationError(f"grader.run must return outputs for splits {sorted(splits)}")
        for split, value in outputs.items():
            try:
                grader.validate(value)
                outputs_io.save(split, value, out / "outputs")
            except Exception as exc:
                raise PresentationError(f"{split}: {exc}") from exc
        result["status"] = "ok"
    except TimeLimitExceeded:
        result.update(status="tle", error="time limit exceeded")
    except PresentationError as exc:
        result.update(status="pe", error=str(exc), traceback=traceback.format_exc())
    except BaseException as exc:  # noqa: BLE001 - anything else the submission raised
        result.update(status="re", error=f"{type(exc).__name__}: {exc}", traceback=traceback.format_exc())
    finally:
        set_alarm(0)
    result.update(stage=stage, wall_s=round(time.monotonic() - START, 3), peak_rss_mb=peak_rss_mb())
    (out / "result.json").write_text(json.dumps(result))


if __name__ == "__main__":
    main()
