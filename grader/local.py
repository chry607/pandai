"""Grade a solution on your own machine with the real harness, verdicts and hidden labels.

    python -m grader.local tasks/<task-id> path/to/solution.py

For authoring and tests. It runs the harness in a separate process with a time limit, but it
is NOT a sandbox: no network block, no memory limit. Verdicts and scores match Modal's.
"""
import argparse
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from grader import taskpkg, verdicts

HARNESS = Path(__file__).resolve().parent / "sandbox" / "harness.py"


def run(task_dir, solution, *, time_limit=None, splits=taskpkg.SPLITS) -> verdicts.Judgement:
    task_dir, solution = Path(task_dir).resolve(), Path(solution).resolve()
    spec = taskpkg.load_spec(task_dir)
    limit = time_limit or spec.time_limit_s
    private = task_dir / "data" / "private"
    with tempfile.TemporaryDirectory(prefix="icaic-") as tmp:
        tmp = Path(tmp)
        sub = tmp / "submission"
        if solution.is_dir():
            shutil.copytree(solution, sub)
        else:
            sub.mkdir()
            shutil.copy(solution, sub / spec.entry)  # baseline.py / reference.py run as the entry
        out = tmp / "out"
        cmd = [sys.executable, "-I", str(HARNESS), "--grader", str(task_dir / "grader.py"),
               "--entry", str(sub / spec.entry), "--public", str(task_dir / "data" / "public"),
               "--out", str(out), "--time-limit", str(limit)]
        cmd += [f"--split={s}={private / s / 'inputs'}" for s in splits]
        info = verdicts.RunInfo(out_dir=out)
        try:
            proc = subprocess.run(cmd, cwd=sub, capture_output=True, text=True, timeout=limit + 30)
            info.exit_code, info.stderr_tail = proc.returncode, proc.stderr[-2000:]
        except subprocess.TimeoutExpired:
            info.timed_out = True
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
