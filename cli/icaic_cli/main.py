"""icaic: the ICAIC platform from the command line.

Coach commands:
    icaic login                          save your personal token (from the admin)
    icaic task new <task-id>             start a task folder from the example
    icaic task test <folder>             check the package, grade baseline + reference locally
    icaic task test <folder> <solution>  grade any solution locally
    icaic task publish <folder>          upload and publish (graded again on the real judge)
    icaic task status <job-id>           result of an earlier publish
"""
import argparse
import getpass
import json
import os
import shutil
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

DEFAULT_API = os.environ.get("ICAIC_API", "https://pandai-jdue.onrender.com")  # production API on Render
CONFIG = Path(os.environ.get("ICAIC_CONFIG", Path.home() / ".config" / "icaic" / "config.json"))
TEMPLATE = Path(__file__).resolve().parent / "template"


# --- config and HTTP ---------------------------------------------------------------------

def load_config() -> dict:
    cfg = json.loads(CONFIG.read_text()) if CONFIG.exists() else {}
    if DEFAULT_API and not cfg.get("api"):
        cfg["api"] = DEFAULT_API
    if os.environ.get("ICAIC_TOKEN"):
        cfg["token"] = os.environ["ICAIC_TOKEN"]
    return cfg


def save_config(cfg: dict):
    CONFIG.parent.mkdir(parents=True, exist_ok=True)
    CONFIG.touch(mode=0o600)
    CONFIG.write_text(json.dumps(cfg, indent=1))


class ApiError(Exception):
    pass


def api(cfg: dict, method: str, path: str, body=None) -> dict:
    if not cfg.get("token") or not cfg.get("api"):
        raise ApiError("not logged in: run `icaic login`")
    req = urllib.request.Request(
        cfg["api"].rstrip("/") + path, method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {cfg['token']}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        try:
            detail = json.loads(e.read()).get("detail", e.reason)
        except ValueError:
            detail = e.reason
        raise ApiError(f"{e.code}: {detail}") from None
    except urllib.error.URLError as e:
        raise ApiError(f"cannot reach {cfg['api']}: {e.reason}") from None


# --- commands ----------------------------------------------------------------------------

def cmd_login(a):
    cfg = load_config()
    if a.api:
        cfg["api"] = a.api
    if not cfg.get("api"):
        cfg["api"] = input("API address (from the admin): ").strip()
    cfg["token"] = getpass.getpass("Personal token (input hidden): ").strip()
    me = api(cfg, "GET", "/me")  # the token is checked before it is saved
    save_config(cfg)
    print(f"Logged in as {me['email']} ({me['role']}) at {cfg['api']}")


def cmd_new(a):
    dest = Path(a.task_id)
    if dest.exists():
        sys.exit(f"{dest} already exists")
    shutil.copytree(TEMPLATE, dest, ignore=shutil.ignore_patterns("__pycache__"))
    y = dest / "task.yaml"
    y.write_text(y.read_text().replace("TASK_ID", dest.name))
    for d in ["data/public/dev/inputs", "data/public/dev/labels"] + [
            f"data/private/{s}/{k}" for s in ("prevalidation", "validation", "test") for k in ("inputs", "labels")]:
        (dest / d).mkdir(parents=True)
    print(f"Created {dest}/ from the example. Next: read {dest}/README.md, then `icaic task test {dest}`.")


def _print_judgement(j, indent="  "):
    print(f"{indent}verdict: {j.verdict}   time: {j.wall_s}s   peak memory: {j.peak_rss_mb} MB")
    for s, r in j.splits.items():
        print(f"{indent}  {s:<14} {r['verdict']:<4} score={r['raw']}")
    if j.error:
        print(f"{indent}error: {j.error}")
    if j.traceback and j.verdict != "OK":
        print(j.traceback)


def cmd_test(a):
    from grader import local, taskpkg

    folder = Path(a.folder)
    problems = taskpkg.check_package(folder)
    for p in problems:
        print(f"package: {p}")
    if problems:
        sys.exit("Fix the package problems above first.")
    spec = taskpkg.load_spec(folder)
    if a.solution:
        j = local.run(folder, a.solution)
        _print_judgement(j, indent="")
        sys.exit(0 if j.verdict == "OK" else 1)

    print("Package OK. Grading baseline and reference on every split (this is what publishing does):")
    res = {}
    for name in ("baseline", "reference"):
        print(f"{name}{spec.ext}")
        res[name] = local.run(folder, folder / f"{name}{spec.ext}")
        _print_judgement(res[name])
    bad = [f"{n} is {j.verdict}" for n, j in res.items() if j.verdict != "OK"]
    if not bad:
        for s in taskpkg.SPLITS:
            lo, hi = res["baseline"].splits[s]["raw"], res["reference"].splits[s]["raw"]
            if not (hi > lo if spec.direction == "higher" else hi < lo):
                bad.append(f"{s}: reference {hi} is not better than baseline {lo}")
    if bad:
        sys.exit("Publishing would refuse this task:\n  " + "\n  ".join(bad))
    print(f"Ready to publish: `icaic task publish {folder}`")


def cmd_publish(a):
    from grader import taskpkg

    folder = Path(a.folder)
    if problems := taskpkg.check_package(folder):
        sys.exit("Not publishable:\n  " + "\n  ".join(problems) + f"\nRun `icaic task test {folder}`.")
    cfg = load_config()
    with tempfile.TemporaryDirectory() as tmp:
        zip_path = taskpkg.pack(folder, Path(tmp) / "package.zip")
        size = zip_path.stat().st_size
        print(f"Packed {folder.name}: {size / 2**20:.1f} MB")
        up = api(cfg, "POST", "/admin/tasks/uploads", {"size_bytes": size})
        print("Uploading (private storage) ...")
        with open(zip_path, "rb") as f:
            req = urllib.request.Request(up["upload_url"], data=f, method="PUT",
                                         headers=up["headers"] | {"Content-Length": str(size)})
            try:
                urllib.request.urlopen(req, timeout=3600).close()
            except urllib.error.URLError as e:
                sys.exit(f"Upload failed: {e}")
    api(cfg, "POST", f"/admin/tasks/publish/{up['job_id']}")
    print(f"Publishing (job {up['job_id']}). Hidden data is stored, then baseline and reference are\n"
          "graded on the real judge; this takes a few minutes plus their running time.")
    _wait(cfg, up["job_id"])


def cmd_status(a):
    _wait(load_config(), a.job_id)


def _wait(cfg, job_id):
    while True:
        job = api(cfg, "GET", f"/admin/tasks/publish/{job_id}")
        if job["status"] == "uploading":
            sys.exit("This job's upload never finished. Run `icaic task publish` again.")
        if job["status"] != "running":
            break
        print(".", end="", flush=True)
        time.sleep(10)
    print()
    r = job["result"] or {}
    if job["status"] == "published":
        print(f"Published {r['task']} version {r['version']}.\nStudent kit: https://huggingface.co/datasets/{r['hf_repo']}")
        print(f"{'split':<14}{'baseline (Min)':>16}{'reference (SC)':>16}")
        for s in sorted(r["min_by_split"], key=["prevalidation", "validation", "test"].index):
            print(f"{s:<14}{r['min_by_split'][s]:>16.6g}{r['sc_by_split'][s]:>16.6g}")
        print(f"reference time on the judge: {r['reference_wall_s']}s")
    elif job["status"] == "rejected":
        print("Not published:\n  " + "\n  ".join(r.get("problems", ["(no reason given)"])))
        for name, run in (r.get("runs") or {}).items():
            if run.get("traceback"):
                print(f"\n{name} traceback:\n{run['traceback']}")
        sys.exit(1)
    else:
        sys.exit(f"Publishing failed on the platform side: {job['error']}\nTell the admin the job id {job_id}.")


def main():
    ap = argparse.ArgumentParser(prog="icaic", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("login", help="save your personal token")
    p.add_argument("--api", help=f"API address (default {DEFAULT_API})")
    p.set_defaults(fn=cmd_login)
    task = sub.add_parser("task", help="write, test and publish tasks (coach)").add_subparsers(dest="sub", required=True)
    p = task.add_parser("new", help="start a task folder from the example"); p.add_argument("task_id"); p.set_defaults(fn=cmd_new)
    p = task.add_parser("test", help="check and grade locally"); p.add_argument("folder")
    p.add_argument("solution", nargs="?", help="a solution file or folder (default: baseline and reference)")
    p.set_defaults(fn=cmd_test)
    p = task.add_parser("publish", help="upload and publish"); p.add_argument("folder"); p.set_defaults(fn=cmd_publish)
    p = task.add_parser("status", help="result of an earlier publish"); p.add_argument("job_id"); p.set_defaults(fn=cmd_status)
    a = ap.parse_args()
    try:
        a.fn(a)
    except ApiError as e:
        sys.exit(f"error: {e}")
    except KeyboardInterrupt:
        sys.exit(130)


if __name__ == "__main__":
    main()
