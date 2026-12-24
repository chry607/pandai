"""Grade a solution on your own machine with the real harness, verdicts and hidden labels.

    python -m grader.local tasks/<task-id> path/to/solution.py

For authoring, tests and practice (`pandai submit` uses run_harness). It runs the harness in a
separate process and stops it at the time and memory limits (watch.py), but it is NOT a sandbox: no
network block. Verdicts and scores match Modal's.
"""
import argparse
import shutil
import signal
import subprocess
import sys
import tempfile
from pathlib import Path

from grader import image, taskpkg, verdicts, watch

HARNESS = Path(__file__).resolve().parent / "sandbox" / "harness.py"
# How long after the limit the harness is stopped from outside. Its own timer ends most runs on time, but
# can't interrupt a long call into a library, and Windows has none.
SLACK_S = 30 if hasattr(signal, "setitimer") else 0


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
    pipe = None if show_output else subprocess.PIPE
    proc, stopped = watch.run(cmd, seconds=time_limit and time_limit + SLACK_S, memory=True,
                              cwd=entry.parent, stdout=pipe, stderr=pipe, text=True)
    if stopped == "time":
        return verdicts.RunInfo(out_dir=Path(out), timed_out=True)
    return verdicts.RunInfo(out_dir=Path(out), oom=stopped == "memory", exit_code=proc.returncode,
                            stderr_tail=(proc.stderr or "")[-2000:])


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
