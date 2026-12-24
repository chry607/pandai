"""Grade a solution on your own machine with the real harness, verdicts and hidden labels.

    python -m grader.local tasks/<task-id> path/to/solution.py

For authoring, tests and practice (`pandai submit` uses run_harness). It runs the harness in a
separate process, but it is NOT a sandbox: no network block, no memory limit. Verdicts and scores
match Modal's.
"""
import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from grader import image, taskpkg, verdicts

HARNESS = Path(__file__).resolve().parent / "sandbox" / "harness.py"


def run_harness(grader, entry, public, splits: dict[str, Path], out, *, time_limit=0,
                interactive=False, delete_inputs=False, show_output=False) -> verdicts.RunInfo:
    """One run of an entry file on these splits. delete_inputs removes the split folders before
    the solution starts: pass copies."""
    entry = Path(entry).resolve()
    cmd = [sys.executable, "-I", str(HARNESS), "--grader", str(grader), "--entry", str(entry),
           "--public", str(public), "--packages", ",".join(image.PINS), "--out", str(out),
           "--time-limit", str(time_limit)]
    cmd += [f"--split={name}={folder}" for name, folder in splits.items()]
    cmd += ["--interactive"] * interactive + ["--delete-inputs"] * delete_inputs
    info = verdicts.RunInfo(out_dir=Path(out))
    try:
        proc = subprocess.run(cmd, cwd=entry.parent, capture_output=not show_output, text=True,
                              timeout=time_limit + 30 if time_limit else None)
        info.exit_code, info.stderr_tail = proc.returncode, (proc.stderr or "")[-2000:]
    except subprocess.TimeoutExpired:
        info.timed_out = True
    return info


def run(task_dir, solution, *, time_limit=None, splits=taskpkg.SPLITS) -> verdicts.Judgement:
    task_dir, solution = Path(task_dir).resolve(), Path(solution).resolve()
    spec = taskpkg.load_spec(task_dir)
    private = task_dir / "data" / "private"
    with tempfile.TemporaryDirectory(prefix="icaic-") as tmp:
        tmp = Path(tmp)
        sub = tmp / "submission"
        if solution.is_dir():
            shutil.copytree(solution, sub)
        else:
            sub.mkdir()
            shutil.copy(solution, sub / spec.entry)  # baseline.py / reference.py run as the entry
        # Copies, deleted once load_inputs returns, as in practice: a grader that reads its hidden
        # files later than that must fail here, before the task is published.
        inputs = {s: tmp / "inputs" / s for s in splits}
        for s, folder in inputs.items():
            shutil.copytree(private / s / "inputs", folder)
        info = run_harness(task_dir / "grader.py", sub / spec.entry, task_dir / "data" / "public", inputs,
                           tmp / "out", time_limit=time_limit or spec.time_limit_s,
                           interactive=spec.interactive, delete_inputs=True)
        return verdicts.judge(info, task_dir / "grader.py", {s: private / s / "labels" for s in splits})


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("task_dir")
    ap.add_argument("solution", help="the entry file, or a folder holding it")
    ap.add_argument("--time-limit", type=float, help="override task.yaml (seconds)")
    args = ap.parse_args()

    problems = taskpkg.check_package(args.task_dir)
    for p in problems:
        print(f"package: {p}")
    j = run(args.task_dir, args.solution, time_limit=args.time_limit)
    print(f"verdict: {j.verdict}   time: {j.wall_s}s   peak memory: {j.peak_rss_mb} MB")
    for s, r in j.splits.items():
        print(f"  {s:<14} {r['verdict']:<4} raw={r['raw']}")
    for line in j.skipped:
        print(f"  skipped notebook magic: {line}")
    if j.error:
        print(f"error: {j.error}")
    if j.traceback and j.verdict != verdicts.OK:
        print(j.traceback)
    sys.exit(0 if j.verdict == verdicts.OK and not problems else 1)


if __name__ == "__main__":
    main()
