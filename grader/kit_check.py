"""Local check for this task: runs the SAME harness the grader uses, on the public dev split.

    python check.py                   # grades solution.py (or solution.ipynb)
    python check.py my_other_try.py

Needs no internet and no account. `pandai submit` puts the solution on the website with its score.
"""
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ICAIC = ROOT / ".icaic"
sys.path.insert(0, str(ICAIC))
import outputs_io  # noqa: E402

MANIFEST = json.loads((ICAIC / "manifest.json").read_text())


def main():
    entry = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / MANIFEST["entry"]
    limit = MANIFEST["time_limit_s"]
    public = ROOT / "data" / "public"
    pins = (ICAIC / "requirements-contest.txt").read_text().split()
    with tempfile.TemporaryDirectory() as out:
        out = Path(out)
        cmd = [sys.executable, "-I", str(ICAIC / "harness.py"), "--grader", str(ICAIC / "grader.py"),
               "--entry", str(entry.resolve()), "--public", str(public), "--packages", ",".join(pins),
               "--out", str(out), "--time-limit", str(limit), f"--split=dev={public / 'dev' / 'inputs'}"]
        cmd += ["--interactive"] * MANIFEST["interactive"]
        try:
            subprocess.run(cmd, cwd=entry.resolve().parent, timeout=limit + 30)
        except subprocess.TimeoutExpired:
            print("verdict: TLE")
            return 1
        try:
            result = json.loads((out / "result.json").read_text())
        except (OSError, ValueError):
            result = {"status": "re", "error": "the process died without a result (crash or out of memory?)"}
        verdict = {"ok": "OK", "pe": "PE", "tle": "TLE"}.get(result.get("status"), "RE")
        for line in result.get("skipped", []):
            print(f"skipped notebook magic: {line}")
        peak = f"   peak memory: {result['peak_rss_mb']} MB" if result.get("peak_rss_mb") else ""
        print(f"time: {result.get('wall_s')}s of {limit}s{peak}")
        if verdict == "OK":
            sys.path.insert(0, str(ICAIC))
            import grader  # the task's grader.py
            try:
                outputs = outputs_io.load(outputs_io.find("dev", out / "outputs"))
                grader.validate(outputs)
                raw = float(grader.score(outputs, public / "dev" / "labels"))
                if not math.isfinite(raw):
                    raise ValueError(f"score is {raw}")
            except Exception as exc:  # noqa: BLE001
                print(f"verdict: PE\nerror: {exc}")
                return 1
            print(f"verdict: OK\ndev score ({MANIFEST['metric']}, {MANIFEST['direction']} is better): {raw:.6f}")
            return 0
        print(f"verdict: {verdict}\nerror: {result.get('error')}")
        if result.get("traceback"):
            print(result["traceback"])
        return 1


if __name__ == "__main__":
    sys.exit(main())
