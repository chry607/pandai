"""Modal app: grade submissions in sandboxes, score practice uploads and publish tasks.

    modal deploy grader/runner.py      # the API (Render) calls these functions by name
    modal run grader/runner.py::grade_file --task tabular-demo --solution path/to/solution.py
    modal run grader/runner.py::evil   # attacks on the sandbox, each with its expected verdict

The API calls:
  grade              a mock contest submission: student code in a sandbox, then scoring
  score_predictions  a practice upload: outputs made on the student's machine, scoring only
  export_inputs      a practice download: hidden inputs, zipped to a presigned R2 URL
  publish_task       a coach's package zip, from a short-lived R2 URL
  release_kit        makes a published kit public on Hugging Face

Volumes
  icaic-task-inputs   /<task>/<version>/{grader.py, task.yaml, public/, splits/<split>/}
                      mounted read-only in that version's sandboxes, so student code can read all of
                      it; of an interactive problem only public/ is mounted
                      /<task>/current.json     the published version
  icaic-task-labels   NEVER mounted in a sandbox, never exported
                      /<task>/<version>/<split>/
                      /<task>/<version>.zip    the coach's package, for `pandai task pull`
                      /<task>/<version>.json   the publish record, reference scores included
"""
import dataclasses
import hashlib
import io
import json
import shutil
import tempfile
import time
import urllib.request
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import modal

from grader import image, taskpkg, verdicts

APP_NAME = "icaic-grader"
HF_ORG = "icaic-upd"
CRASH_RETRIES = 2
SLACK_S = 60  # sandbox lifetime beyond the time limit: startup, output copy

app = modal.App(APP_NAME)
CONTEST = image.contest_image()
RUNNER = CONTEST.add_local_python_source("grader")  # pyyaml, pydantic and huggingface_hub come with the list
INPUTS = modal.Volume.from_name("icaic-task-inputs", create_if_missing=True)
LABELS = modal.Volume.from_name("icaic-task-labels", create_if_missing=True)
SANDBOX_DIR = Path(verdicts.__file__).resolve().parent / "sandbox"  # also right when run as /root/runner.py

PLATFORM = {"START_FAILED", "PREEMPTED", "MEMORY_CONTENTION", "PLATFORM_ERROR", "SPEND_LIMIT",
            "APP_STOPPED", "SCHEDULING_TIMEOUT", "SECURITY_POLICY", "UNKNOWN"}


def _sandbox_run(spec, task_id, ver, files: dict[str, bytes], out_dir: Path) -> verdicts.RunInfo:
    """One run of the harness in a fresh sandbox. Never raises: failures become RunInfo fields.

    The solution can read everything of the problem but its labels. In an interactive problem the hidden
    inputs are the answer, so there it is only the public data: the harness gets a copy of the inputs, reads
    and deletes it, and runs the solution as a user who can't look into the harness."""
    limit = spec.time_limit_s
    info = verdicts.RunInfo(out_dir=out_dir)
    sb = None
    task, seen, options = "/task", {"/task": f"{task_id}/{ver}"}, []
    if spec.interactive:
        task, seen = "/hidden", {"/task/public": f"{task_id}/{ver}/public"}
        options = ["--interactive", "--user", "nobody", "--delete-inputs"]
    try:
        sb = modal.Sandbox.create(
            app=modal.App.lookup(APP_NAME + "-sandboxes", create_if_missing=True),
            image=CONTEST, block_network=True, gpu="T4" if spec.gpu else None,
            cpu=(0.5, image.CPUS), memory=(2048, image.MEMORY_MB), timeout=int(limit + SLACK_S * 3),
            volumes={at: INPUTS.with_mount_options(read_only=True, sub_path=path) for at, path in seen.items()})
        for name in ("harness.py", "outputs_io.py"):
            sb.filesystem.write_bytes((SANDBOX_DIR / name).read_bytes(), f"/icaic/{name}")
        for name, data in files.items():
            sb.filesystem.write_bytes(data, f"/submission/{name}")
        if spec.interactive:
            _copy_in(sb, Path(f"/inputs/{task_id}/{ver}"), task)
        start = time.monotonic()
        proc = sb.exec(
            "python", "-I", "/icaic/harness.py", "--grader", f"{task}/grader.py",
            "--entry", f"/submission/{spec.entry}", "--public", "/task/public",
            "--packages", ",".join(image.PINS), "--out", "/out",
            "--time-limit", str(limit), *[f"--split={s}={task}/splits/{s}" for s in taskpkg.SPLITS], *options,
            workdir="/submission", timeout=int(limit + SLACK_S))
        info.exit_code = proc.wait()
        info.stderr_tail = proc.stderr.read()[-2000:]
        info.timed_out = time.monotonic() - start >= limit + SLACK_S - 1
        reason = _termination_reason(sb, abnormal=info.exit_code != 0)
        if reason == "MEMORY_LIMIT":
            info.oom = True
        elif reason == "TIMEOUT":
            info.timed_out = True
        elif reason in PLATFORM:
            info.platform_error = f"sandbox {reason.lower()}"
        else:
            _copy_out(sb, out_dir)
    except modal.exception.Error as exc:
        info.platform_error = f"{type(exc).__name__}: {exc}"
    finally:
        if sb is not None:
            sb.terminate()
    return info


def _copy_in(sb, task_in: Path, dest: str):
    """The grader and the hidden inputs onto the sandbox's own disk, where the harness can delete them."""
    data = io.BytesIO()
    with zipfile.ZipFile(data, "w", zipfile.ZIP_DEFLATED) as z:
        for p in (task_in / "grader.py", *taskpkg.files(task_in / "splits")):
            z.write(p, p.relative_to(task_in).as_posix())
    sb.filesystem.write_bytes(data.getvalue(), f"{dest}/all.zip")
    if sb.exec("sh", "-c", f"cd {dest} && python -I -m zipfile -e all.zip . && rm all.zip", timeout=300).wait():
        raise modal.exception.ExecutionError("the hidden inputs could not be copied into the sandbox")


def _termination_reason(sb, abnormal: bool, wait_s=30) -> str | None:
    """Why the sandbox died, or None while it is still running. The harness always exits 0, so a
    non-zero exit means it was killed: give Modal a moment to record the sandbox's own end
    (MEMORY_LIMIT, PREEMPTED, ...), which can lag behind the exec stream breaking."""
    deadline = time.monotonic() + (wait_s if abnormal else 0)
    while True:
        status = sb.status()
        if not status.is_running:
            return (status.termination_reason_name or "UNKNOWN").upper()  # reported lowercase, e.g. memory_limit
        if time.monotonic() >= deadline:
            return None
        time.sleep(1)


def _copy_out(sb, out_dir: Path, max_bytes=200 * 2**20):
    """result.json and outputs/* out of the sandbox, size-capped. Missing files are fine:
    the judge turns them into RE/PE."""
    out_dir.mkdir(parents=True, exist_ok=True)
    try:
        (out_dir / "result.json").write_bytes(sb.filesystem.read_bytes("/out/result.json")[:1_000_000])
        entries = sb.filesystem.list_files("/out/outputs")
    except modal.exception.Error:
        return
    (out_dir / "outputs").mkdir(exist_ok=True)
    for e in entries:
        name = Path(e.name).name
        if Path(name).suffix in {".npz", ".json"} and (e.size or 0) <= max_bytes:
            (out_dir / "outputs" / name).write_bytes(sb.filesystem.read_bytes(f"/out/outputs/{name}"))


@app.function(image=RUNNER, volumes={"/inputs": INPUTS, "/labels": LABELS}, timeout=4 * 3600,
              max_containers=4)
def grade(task_id: str, ver: str, files: dict[str, bytes], time_limit_s: int | None = None) -> dict:
    """Grade one submission on every split. files: {filename: bytes}, must include the entry."""
    INPUTS.reload()
    LABELS.reload()
    spec = taskpkg.load_spec(f"/inputs/{task_id}/{ver}")
    spec.time_limit_s = time_limit_s or spec.time_limit_s  # shorter in the attack tests only
    if spec.entry not in files:
        return dataclasses.asdict(verdicts.Judgement(verdicts.PE, error=f"missing {spec.entry}"))
    labels = {s: Path(f"/labels/{task_id}/{ver}/{s}") for s in taskpkg.SPLITS}
    for attempt in range(1 + CRASH_RETRIES):  # noqa: B007 - counted in the answer below
        with tempfile.TemporaryDirectory() as tmp:
            run = _sandbox_run(spec, task_id, ver, files, Path(tmp))
            j = verdicts.judge(run, f"/inputs/{task_id}/{ver}/grader.py", labels)
        if j.verdict != verdicts.CRASH or "spend_limit" in (j.error or ""):
            break
    return dataclasses.asdict(j) | {"attempts": attempt + 1, "exit_code": run.exit_code}


def _better(a: float, b: float, direction: str) -> bool:
    return a > b if direction == "higher" else a < b


MAX_PACKAGE = 5 * 2**30      # = the API's upload limits
MAX_PREDICTIONS = 50 * 2**20


def _download(url: str, dest: Path, limit: int):
    with urllib.request.urlopen(url, timeout=60) as r, open(dest, "wb") as f:
        total = 0
        while chunk := r.read(2**20):
            total += len(chunk)
            if total > limit:
                raise ValueError(f"the file is larger than {limit // 2**20} MB")
            f.write(chunk)


@app.function(image=RUNNER, volumes={"/inputs": INPUTS, "/labels": LABELS}, timeout=900, max_containers=4)
def score_predictions(task_id: str, ver: str, splits: list[str], url: str, sha256: str) -> dict:
    """Score a practice upload: a zip of each split's outputs, made on the student's own machine.
    No student code runs here; the outputs are as untrusted as a sandbox's."""
    INPUTS.reload()
    LABELS.reload()
    with tempfile.TemporaryDirectory() as tmp:
        zip_path = Path(tmp) / "predictions.zip"
        _download(url, zip_path, MAX_PREDICTIONS)
        if hashlib.sha256(zip_path.read_bytes()).hexdigest() != sha256:
            return dataclasses.asdict(verdicts.Judgement(verdicts.CRASH, error="the upload arrived damaged"))
        return dataclasses.asdict(verdicts.judge_upload(
            zip_path, f"/inputs/{task_id}/{ver}/grader.py",
            {s: Path(f"/labels/{task_id}/{ver}/{s}") for s in splits}))


@app.function(image=RUNNER, volumes={"/inputs": INPUTS}, timeout=1800)
def export_inputs(task_id: str, ver: str, splits: list[str], upload_url: str) -> int:
    """Zip some splits' hidden inputs to a presigned R2 URL, for practice on students' machines.
    The labels Volume is not mounted here, so labels cannot end up in the zip."""
    INPUTS.reload()
    root = Path(f"/inputs/{task_id}/{ver}")
    if taskpkg.load_spec(root).interactive:
        raise ValueError(f"{task_id} is interactive: its hidden inputs are the answer")
    with tempfile.TemporaryDirectory() as tmp:
        zip_path = Path(tmp) / "inputs.zip"
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, allowZip64=True) as z:
            for s in splits:
                for p in taskpkg.files(root / "splits" / s):
                    z.write(p, f"{s}/{p.relative_to(root / 'splits' / s).as_posix()}")
        size = zip_path.stat().st_size
        with open(zip_path, "rb") as f:
            urllib.request.urlopen(urllib.request.Request(upload_url, data=f, method="PUT", headers={
                "Content-Type": "application/zip", "Content-Length": str(size)}), timeout=1200).close()
        return size


@app.function(image=RUNNER, volumes={"/inputs": INPUTS, "/labels": LABELS},
              secrets=[modal.Secret.from_name("icaic-hf")], timeout=4 * 3600)
def publish_task(package_url: str) -> dict:
    """Publish a task package zip (task.yaml at its top) downloaded from package_url.
    Nothing public happens until the hidden data is stored and baseline + reference pass."""
    import os

    from huggingface_hub import HfApi

    with tempfile.TemporaryDirectory() as work:
        work = Path(work)
        try:
            _download(package_url, work / "package.zip", MAX_PACKAGE)
            src = taskpkg.unpack(work / "package.zip", work)
        except Exception as exc:  # noqa: BLE001 - a bad upload is the coach's error, not a crash
            return {"ok": False, "problems": [f"could not read the package: {exc}"]}
        return _publish(src, work / "package.zip", HfApi(token=os.environ["HF_TOKEN"]))


@app.function(image=RUNNER, secrets=[modal.Secret.from_name("icaic-hf")], timeout=120)
def release_kit(task_id: str) -> None:
    """Make a kit public: its problem opened for practice, or its contest started. Until then the
    Hugging Face repo is private, so an upcoming mock's problem can't be read there."""
    import os

    from huggingface_hub import HfApi

    HfApi(token=os.environ["HF_TOKEN"]).update_repo_settings(
        f"{HF_ORG}/icaic-{task_id}", repo_type="dataset", private=False)


MAX_KIT_ZIP = 2**30  # larger kits are only offered file by file (`pandai get`)


def _publish(src: Path, package: Path, api) -> dict:
    from grader import kit

    graded = _store_and_grade(src)
    if not graded["ok"]:
        return graded
    spec, ver = taskpkg.load_spec(src), graded["version"]

    # 3. only now: the student kit → Hugging Face. A new repo starts private (release_kit).
    repo = f"{HF_ORG}/icaic-{spec.id}"
    with tempfile.TemporaryDirectory() as tmp:
        kit_dir = kit.build_kit(src, Path(tmp) / spec.id, ver)
        zipped = kit.zip_kit(kit_dir, Path(tmp) / "kit.zip")
        if has_zip := zipped.stat().st_size <= MAX_KIT_ZIP:
            shutil.move(zipped, kit_dir / "kit.zip")
        api.create_repo(repo, repo_type="dataset", private=True, exist_ok=True)
        commit = api.upload_folder(folder_path=kit_dir, repo_id=repo, repo_type="dataset",
                                   commit_message=f"publish {spec.id} {ver}", delete_patterns="*")

    record = {"ok": True, "task": spec.id, "version": ver, "spec": spec.model_dump(),
              "statement": (src / "statement.md").read_text(),
              "hf_repo": repo, "hf_revision": commit.oid, "kit_zip": has_zip,
              "min_by_split": graded["min_by_split"], "sc_by_split": graded["sc_by_split"],
              "reference_wall_s": graded["reference_wall_s"],
              "published_at": datetime.now(timezone.utc).isoformat()}
    # On the labels Volume: sandboxes can read everything on the inputs one.
    shutil.copy(package, f"/labels/{spec.id}/{ver}.zip")
    Path(f"/labels/{spec.id}/{ver}.json").write_text(json.dumps(record, indent=1))
    LABELS.commit()
    Path(f"/inputs/{spec.id}/current.json").write_text(json.dumps({"version": ver}))
    INPUTS.commit()
    return record


def _store_and_grade(src: Path) -> dict:
    """Steps 1-2 of publishing: package check, hidden data → Volumes, baseline + reference graded
    in sandboxes. Nothing public; the task's published version (current.json) is not changed."""
    if problems := taskpkg.check_package(src):
        return {"ok": False, "problems": problems}
    spec = taskpkg.load_spec(src)
    ver = taskpkg.version(src)[:16]
    task_in, task_lab = Path("/inputs") / spec.id / ver, Path("/labels") / spec.id / ver

    # 1. hidden data → volumes (content-addressed: an existing version is left as it is)
    (task_in / "publish.json").unlink(missing_ok=True)  # reference scores; older publishes put them here
    if not (task_in / "task.yaml").exists():
        ignore = shutil.ignore_patterns(*taskpkg.IGNORED)
        shutil.copytree(src / "data" / "public", task_in / "public", ignore=ignore)
        for s in taskpkg.SPLITS:
            shutil.copytree(src / "data" / "private" / s / "inputs", task_in / "splits" / s, ignore=ignore)
            shutil.copytree(src / "data" / "private" / s / "labels", task_lab / s, ignore=ignore)
        shutil.copy(src / "grader.py", task_in / "grader.py")
        shutil.copy(src / "task.yaml", task_in / "task.yaml")  # written last: marks the copy complete
        INPUTS.commit()
        LABELS.commit()

    # 2. baseline and reference through the real grading path
    calls = {name: grade.spawn(spec.id, ver, {spec.entry: (src / f"{name}{spec.ext}").read_bytes()})
             for name in ("baseline", "reference")}
    res = {name: c.get() for name, c in calls.items()}
    problems = [f"{name}: {r['verdict']} ({r['error']})" for name, r in res.items() if r["verdict"] != "OK"]
    if problems:
        return {"ok": False, "version": ver, "problems": problems, "runs": res}
    mins = {s: r["raw"] for s, r in res["baseline"]["splits"].items()}
    scs = {s: r["raw"] for s, r in res["reference"]["splits"].items()}
    problems = [f"{s}: reference {scs[s]} is not better than baseline {mins[s]} ({spec.direction} is better)"
                for s in taskpkg.SPLITS if not _better(scs[s], mins[s], spec.direction)]
    if problems:
        return {"ok": False, "version": ver, "problems": problems, "min": mins, "sc": scs}

    return {"ok": True, "task": spec.id, "version": ver, "min_by_split": mins, "sc_by_split": scs,
            "reference_wall_s": res["reference"]["wall_s"], "runs": res}


@app.function(image=RUNNER, volumes={"/inputs": INPUTS, "/labels": LABELS}, timeout=4 * 3600)
def dry_run_task(package_zip: bytes) -> dict:
    """Grade a task in the cloud like publishing does, without publishing it (no Hugging Face)."""
    with tempfile.TemporaryDirectory() as work:
        (Path(work) / "package.zip").write_bytes(package_zip)
        try:
            src = taskpkg.unpack(Path(work) / "package.zip", work)
        except Exception as exc:  # noqa: BLE001
            return {"ok": False, "problems": [f"could not read the package: {exc}"]}
        return _store_and_grade(src)


@app.local_entrypoint()
def dry_run(task_dir: str):
    """modal run grader/runner.py::dry_run --task-dir tasks/<id>   (developer machine; small tasks:
    the zip is sent as the call's argument)"""
    if problems := taskpkg.check_package(task_dir):
        raise SystemExit("not publishable:\n  " + "\n  ".join(problems))
    with tempfile.TemporaryDirectory() as tmp:
        data = taskpkg.pack(task_dir, Path(tmp) / "p.zip").read_bytes()
    r = dry_run_task.remote(data)
    for name, run in (r.get("runs") or {}).items():
        print(f"{name}: {run['verdict']}  time {run['wall_s']}s  peak {run['peak_rss_mb']} MB  attempts {run['attempts']}")
        for split, sr in run["splits"].items():
            print(f"    {split:<14} {sr['raw']}")
    print("OK: publishing would accept this task" if r["ok"] else "REFUSED:\n  " + "\n  ".join(r["problems"]))


@app.local_entrypoint()
def grade_file(task: str, solution: str):
    ver = json.loads(b"".join(INPUTS.read_file(f"{task}/current.json")))["version"]
    entry = taskpkg.TaskSpec.model_validate(
        __import__("yaml").safe_load(b"".join(INPUTS.read_file(f"{task}/{ver}/task.yaml")))).entry
    print(json.dumps(grade.remote(task, ver, {entry: Path(solution).read_bytes()}), indent=1))


@app.local_entrypoint()
def evil():
    """Run every attack in grader/tests/evil.py against the published sample problems, in real sandboxes."""
    from grader.tests.evil import CASES

    current = {task: json.loads(b"".join(INPUTS.read_file(f"{task}/current.json")))["version"]
               for task in {c.task for c in CASES.values()}}
    calls = {name: grade.spawn(c.task, current[c.task], {"solution.py": c.source.encode()}, c.time_limit_s)
             for name, c in CASES.items()}
    wrong = 0
    for name, call in calls.items():
        r = call.get()
        ok = r["verdict"] == CASES[name].verdict
        wrong += not ok
        print(f"{'ok  ' if ok else 'FAIL'} {name:<32} {r['verdict']:<5} (expected {CASES[name].verdict})  {r['error'] or ''}"[:200])
    raise SystemExit(f"{wrong} attack(s) got the wrong verdict" if wrong else 0)
