"""What problem setters run: write, test and publish task packages."""
import shutil
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

from icaic_cli.client import ApiError, api, download, load_config, request, upload

TEMPLATE = Path(__file__).resolve().parent / "template"


def new(a):
    dest = Path(a.task_id)
    if dest.exists():
        sys.exit(f"{dest} already exists")
    shutil.copytree(TEMPLATE, dest, ignore=shutil.ignore_patterns("__pycache__"))
    y = dest / "task.yaml"
    y.write_text(y.read_text().replace("TASK_ID", dest.name))
    for d in ["data/public/dev/inputs", "data/public/dev/labels"] + [
            f"data/private/{s}/{k}" for s in ("prevalidation", "validation", "test") for k in ("inputs", "labels")]:
        (dest / d).mkdir(parents=True)
    print(f"Created {dest}/ from the example. Next: read {dest}/README.md, then `pandai task test {dest}`.")


def _print_judgement(j, indent="  "):
    print(f"{indent}verdict: {j.verdict}   time: {j.wall_s}s   peak memory: {j.peak_rss_mb} MB")
    for s, r in j.splits.items():
        print(f"{indent}  {s:<14} {r['verdict']:<4} score={r['raw']}")
    if j.error:
        print(f"{indent}error: {j.error}")
    if j.traceback and j.verdict != "OK":
        print(j.traceback)


def kit(a):
    """The folder students will get, to try the problem as one of them before it is published."""
    from grader import kit as kits
    from grader import taskpkg

    folder = _checked(a.folder)
    out = Path(f"{folder.name}-kit.zip")
    with tempfile.TemporaryDirectory() as tmp:
        kits.zip_kit(kits.build_kit(folder, Path(tmp) / folder.name, taskpkg.version(folder)[:16]), out)
    print(f"Wrote {out}: what a student will have, without the hidden data. Let somebody solve it with only that.")


def _checked(name: str) -> Path:
    from grader import taskpkg

    folder = Path(name).resolve()  # `.` works from inside the task folder
    if problems := taskpkg.check_package(folder):
        sys.exit("The package is not ready:\n  " + "\n  ".join(problems) + f"\nRun `pandai task test {name}`.")
    return folder


def test(a):
    from grader import local, taskpkg

    folder = Path(a.folder).resolve()  # `.` works from inside the task folder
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
    print(f"Ready to publish: `pandai task publish {a.folder}`. For a blind solve first: `pandai task kit {a.folder}`")


def _ask(question: str):
    if not sys.stdin.isatty():
        sys.exit(f"{question}\nNothing was changed. To go ahead, add --yes.")
    if input(f"{question} [y/N] ").strip().lower() not in ("y", "yes"):
        sys.exit("Nothing was changed.")


def publish(a):
    from grader import taskpkg

    folder = _checked(a.folder)
    cfg = load_config()
    with tempfile.TemporaryDirectory() as tmp:
        zip_path = taskpkg.pack(folder, Path(tmp) / "package.zip")
        size = zip_path.stat().st_size
        n = len(taskpkg.package_files(folder))
        print(f"Packed {folder.name}: {n} files, {size / 2**20:.1f} MB")
        if skipped := taskpkg.left_out(folder):
            print("Left on your computer (not part of a task package): " + ", ".join(skipped))
        up = api(cfg, "POST", "/admin/tasks/uploads", {"size_bytes": size})
        print("Uploading (private storage) ...")
        upload(up, zip_path)
    start = f"/admin/tasks/publish/{up['job_id']}"
    try:
        api(cfg, "POST", start + "?confirm=true" * a.yes)
    except ApiError as e:
        if e.status != 428:  # 428: the API wants to know if this is meant
            raise
        _ask(f"{e}\nPublish anyway?")
        api(cfg, "POST", start + "?confirm=true")
    print(f"Publishing (job {up['job_id']}). Hidden data is stored, then baseline and reference are\n"
          "graded on the real judge; this takes a few minutes plus their running time.")
    _wait(cfg, up["job_id"])


def status(a):
    _wait(load_config(), a.job_id)


def open_task(a):
    api(load_config(), "POST", f"/admin/tasks/{urllib.parse.quote(a.task_id)}/open")
    print(f"Students can practise on {a.task_id} now. Once one of them has, it can't be used in a contest.")


def delete(a):
    if not a.yes:
        _ask(f"Students and contests can't use {a.task_id} any more after this. Its results stay.\nDelete it?")
    api(load_config(), "DELETE", f"/admin/tasks/{urllib.parse.quote(a.task_id)}")
    print(f"Deleted {a.task_id}. `pandai task restore {a.task_id}` brings it back.")


def restore(a):
    api(load_config(), "POST", f"/admin/tasks/{urllib.parse.quote(a.task_id)}/restore")
    print(f"{a.task_id} is back, hidden from students until `pandai task open {a.task_id}` or a contest with it.")


def _wait(cfg, job_id):
    while True:
        job = api(cfg, "GET", f"/admin/tasks/publish/{job_id}")
        if job["status"] == "uploading":
            sys.exit("This job's upload never finished. Run `pandai task publish` again.")
        if job["status"] != "running":
            break
        print(".", end="", flush=True)
        time.sleep(10)
    print()
    r = job["result"] or {}
    if job["status"] == "published":
        print(f"Published {r['task']} version {r['version']}. A new problem stays hidden from students until\n"
              f"`pandai task open {r['task']}`, or until a contest with it starts.")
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


def pull(a):
    from grader import taskpkg

    dest = Path(a.into or ".").resolve() / a.task_id
    if dest.exists():
        sys.exit(f"{dest} already exists; move it away or pass --into <another folder>.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    cfg = load_config()
    path = f"/admin/tasks/{urllib.parse.quote(a.task_id)}/package"
    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        zip_path = Path(tmp) / "package.zip"
        download(request(cfg, "GET", path + (f"?version={a.version}" if a.version else "")), zip_path)
        taskpkg.unpack(zip_path, tmp).rename(dest)
    print(f"Downloaded {a.task_id} version {taskpkg.version(dest)} into {dest}\n"
          f"Edit it, then `pandai task test {a.task_id}` and `pandai task publish {a.task_id}`: "
          "any change publishes a new version.")
