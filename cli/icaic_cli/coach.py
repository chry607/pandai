"""What problem setters run: write, test and publish task packages."""
import importlib.util
import re
import shutil
import sys
import tempfile
import time
import urllib.parse
from pathlib import Path

from icaic_cli.client import ApiError, api, download, load_config, request, upload

TEMPLATE = Path(__file__).resolve().parent / "template"  # for programmers; create.py makes a whole problem from a table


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


def check(folder: Path) -> bool:
    """Everything publishing looks at, on this computer: the files, then the baseline, the reference and the starter."""
    from grader import local, taskpkg

    if problems := taskpkg.check_package(folder):
        print("The folder is not complete yet:\n  " + "\n  ".join(problems))
        return False
    print("The files are all there. Running the baseline, the reference and the starter on every split:")
    spec = taskpkg.load_spec(folder)
    runs = {"baseline": folder / f"baseline{spec.ext}", "reference": folder / f"reference{spec.ext}",
            "starter": folder / "starter" / spec.entry}
    res = {}
    for name, file in runs.items():
        print(file.relative_to(folder))
        res[name] = local.run(folder, file)
        _print_judgement(res[name])
    better = (lambda x, y: x > y) if spec.direction == "higher" else (lambda x, y: x < y)
    base, ref, start = (res[n] for n in runs)
    bad = [f"the {n} doesn't run: {res[n].verdict}" for n in ("baseline", "reference") if res[n].verdict != "OK"]
    if not bad:
        raw = {s: (base.splits[s]["raw"], ref.splits[s]["raw"]) for s in taskpkg.SPLITS}
        bad = [f"on {s}, the reference ({hi:.6g}) is not better than the baseline ({lo:.6g})" for s, (lo, hi) in raw.items() if not better(hi, lo)]
        if bad:
            bad.append("The baseline is worth 0 points and the reference sets the top, so the reference must win everywhere. "
                       "Improve the reference, or give the problem more rows or columns that say more about the answer.")
    if bad:
        print("\nPublishing would refuse this problem:\n  " + "\n  ".join(bad))
        return False
    # Not a reason to refuse: some problems start students from more than nothing on purpose.
    if start.verdict != "OK":
        print(f"\nNote: the starter ends with {start.verdict}. Students like one that runs, with answers worth 0 points.")
    elif any(better(start.splits[s]["raw"], lo) for s, (lo, _) in raw.items()):
        print("\nNote: the starter already earns points on the hidden tests. Students could hand it in as it is.")
    return True


def _hardware_note(folder: Path) -> str | None:
    """Where task.yaml's `gpu` and the reference solution disagree. A guess from its text, so it only tells."""
    from grader import taskpkg

    spec = taskpkg.load_spec(folder)
    code = (folder / f"reference{spec.ext}").read_text(encoding="utf-8")
    if not spec.gpu and "cuda" in code:
        return ("The reference solution uses a GPU (cuda), but task.yaml says `gpu: false`: the judge will run every "
                "solution on a CPU. If the problem needs a GPU, change that line to `gpu: true`.")
    if spec.gpu and not re.search(r"cuda|Trainer|Accelerator|device_map|accelerator|\bGPU\b", code):
        return ("task.yaml says `gpu: true`, but the reference solution doesn't seem to use a GPU. A GPU costs more for "
                "every submission. If a CPU is enough, change that line to `gpu: false`.")
    return None


def test(a):
    from grader import local

    folder = Path(a.folder).resolve()  # `.` works from inside the task folder
    if a.solution:
        j = local.run(_checked(a.folder), a.solution)
        _print_judgement(j, indent="")
        sys.exit(0 if j.verdict == "OK" else 1)
    if not check(folder):
        sys.exit(1)
    if note := _hardware_note(folder):
        print(f"\nNote: {note}")
    print(f"\nReady to publish: `pandai task publish {a.folder}`. For a blind solve first: `pandai task kit {a.folder}`")


def _check_first(folder: Path):
    """Before an upload: what the judge would refuse in some minutes is refused here in seconds."""
    from grader import taskpkg

    if missing := [m for m in ("numpy", "pandas", "sklearn", "torch") if importlib.util.find_spec(m) is None]:
        sys.exit(f"The checks before an upload need the contest's packages ({', '.join(missing)} not found): install "
                 "pandai[contest] with the line from the website. To upload unchecked, add --skip-checks.")
    if taskpkg.load_spec(folder).gpu:
        import torch

        if not torch.cuda.is_available():
            return print("This problem needs a GPU, which this computer doesn't have: only the files were checked here. "
                         "The judge runs the solutions.")
    print("Checking before the upload ...")
    if not check(folder):
        sys.exit("\nNothing was uploaded.")
    print("\nAll checks passed.")


def _ask(question: str):
    if not sys.stdin.isatty():
        sys.exit(f"{question}\nNothing was changed. To go ahead, add --yes.")
    if input(f"{question} [y/N] ").strip().lower() not in ("y", "yes"):
        sys.exit("Nothing was changed.")


def publish(a):
    from grader import taskpkg

    folder = _checked(a.folder)
    cfg = load_config()
    api(cfg, "GET", "/me")  # not logged in, or not a setter's token: said before the checks, not after
    if (note := _hardware_note(folder)) and not a.yes:
        _ask(f"{note}\nPublish it as it is?")
    if not a.skip_checks:
        _check_first(folder)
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
    print(f"Deleted {a.task_id}. `pandai task restore {a.task_id}` brings it back within 30 days.")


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
