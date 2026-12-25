"""What students run: get a problem, check it, submit it for practice or to a mock."""
import contextlib
import hashlib
import json
import os
import shutil
import signal
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

from icaic_cli.client import ApiError, api, download, load_config, upload

HF = "https://huggingface.co"


# --- the problem's folder ------------------------------------------------------------------

def find_kit(target: str | None) -> tuple[Path, Path, dict]:
    """(kit folder, solution file, manifest) for a kit folder, a solution file, or nothing: the
    folder we are in."""
    path = Path(target or ".").resolve()
    if not path.exists():
        sys.exit(f"{target} does not exist")
    here = [path, *path.parents] + ([] if path.is_dir() else [Path.cwd(), *Path.cwd().parents])
    for kit in here:
        if (kit / ".icaic" / "manifest.json").is_file():
            manifest = json.loads((kit / ".icaic" / "manifest.json").read_text())
            entry = kit / manifest["entry"] if path.is_dir() else path
            if not entry.is_file():
                sys.exit(f"{entry} does not exist")
            if entry.suffix != Path(manifest["entry"]).suffix:
                sys.exit(f"this problem wants a {Path(manifest['entry']).suffix} file, not {entry.name}")
            return kit, entry, manifest
    sys.exit("this is not a problem folder: run `pandai get <problem>`, then work inside the folder it makes")


def get(a):
    """The kit from Hugging Face. Again later: everything but your solution is brought up to date."""
    cfg = load_config()
    if not a.task_id:
        for t in (tasks := api(cfg, "GET", "/tasks")["tasks"]):
            print(f"{t['id']:<28}{t['title']}{'  (GPU)' if t['gpu'] else ''}")
        return print("Get one with `pandai get <name>`." if tasks else "No problems are open for practice yet.")
    query = f"?contest={a.contest}" if a.contest else ""
    task = api(cfg, "GET", f"/tasks/{urllib.parse.quote(a.task_id)}{query}")
    dest = (Path(a.into or ".") / task["id"]).resolve()
    manifest = dest / ".icaic" / "manifest.json"
    if dest.exists() and not manifest.is_file():
        sys.exit(f"{dest} exists and is not a problem folder; move it away or pass --into <another folder>")
    if manifest.is_file() and json.loads(manifest.read_text())["version"] == task["version"]:
        return print(f"{dest} is up to date.")
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest.parent, prefix=".icaic-") as tmp:
        new = _download_kit(task, Path(tmp))
        if not dest.exists():
            new.rename(dest)
            print(f"{task['title']} is in {dest}\nWrite {task['spec']['entry']}, then `pandai test` there.")
        else:
            (new / task["spec"]["entry"]).unlink()
            shutil.rmtree(dest / ".icaic")
            shutil.rmtree(dest / "data" / "public", ignore_errors=True)
            shutil.copytree(new, dest, dirs_exist_ok=True)
            print(f"Updated {dest} to version {task['version']}. Your {task['spec']['entry']} was left alone.")
    print("Then `pandai submit`" + (f" (contest {task['contest_id']})." if task["contest_id"]
                                   else " puts it on the website with its score."))


def _download_kit(task: dict, tmp: Path) -> Path:
    if task["kit_zip"]:
        print("Downloading ...")
        download(task["kit_zip"], tmp / "kit.zip")
        with zipfile.ZipFile(tmp / "kit.zip") as z:
            z.extractall(tmp)
        return tmp / task["id"]
    # Kits over 1 GB, and problems published before there was a kit.zip: file by file.
    kit = tmp / task["id"]
    where = f"{task['hf_repo']}/{{}}/{task['hf_revision']}"
    url, files = f"{HF}/api/datasets/{where.format('tree')}?recursive=true", []
    while url:
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                files += [f["path"] for f in json.load(r) if f["type"] == "file"]
                link = r.headers.get("Link") or ""
        except OSError as e:
            raise ApiError(f"download failed: {e}") from None
        url = link[link.index("<") + 1:link.index(">")] if 'rel="next"' in link else None
    files = [f for f in files if f not in (".gitattributes", "README.md", "kit.zip")]
    for i, f in enumerate(files, 1):
        print(f"\rDownloading {i}/{len(files)} ", end="", flush=True)
        (kit / f).parent.mkdir(parents=True, exist_ok=True)
        download(f"{HF}/datasets/{where.format('resolve')}/{urllib.parse.quote(f)}", kit / f)
    print()
    return kit


def test(a):
    """The kit's own check.py: the judge's harness on the public dev split, without any network. It keeps
    the time limit itself; the memory limit is kept here."""
    from grader import watch
    kit, entry, manifest = find_kit(a.target)
    if note := watch.time_text(manifest["time_limit_s"]):
        print(note, flush=True)
    # check.py reads the limit from the kit's manifest; here it is the one for this computer.
    run = ("import runpy, sys; kit = runpy.run_path(sys.argv[1]); kit['MANIFEST']['time_limit_s'] = int(sys.argv[3]); "
           "del sys.argv[3], sys.argv[0]; sys.exit(kit['main']())")
    done, stopped = watch.run([sys.executable, "-c", run, str(kit / "check.py"), str(entry),
                               str(watch.time_limit(manifest["time_limit_s"]))], memory=True)
    if stopped:
        sys.exit(f"verdict: MLE\nstopped: {watch.memory_text()}")
    sys.exit(done.returncode)


# --- practice ------------------------------------------------------------------------------

def _abandoned(folder: Path) -> bool:
    """Whether the run that made this folder is gone without having deleted it."""
    if os.name != "posix":  # on Windows os.kill would stop that process instead of looking for it
        return time.time() - folder.stat().st_mtime > 24 * 3600
    try:
        os.kill(int(folder.name.split("-")[2]), 0)
    except ProcessLookupError:
        return True
    except (PermissionError, ValueError, IndexError):
        pass
    return False


@contextlib.contextmanager
def private_folder():
    """A folder only this user can open, deleted however the run ends: success, error, Ctrl-C, a
    closed terminal. What a run left behind when it was killed outright, the next one deletes."""
    for old in Path(tempfile.gettempdir()).glob("icaic-eval-*"):
        if _abandoned(old):
            shutil.rmtree(old, ignore_errors=True)
    for name in ("SIGTERM", "SIGHUP"):
        if hasattr(signal, name):
            signal.signal(getattr(signal, name), lambda number, _: sys.exit(128 + number))
    folder = Path(tempfile.mkdtemp(prefix=f"icaic-eval-{os.getpid()}-"))
    try:
        yield folder
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def _listed(cfg: dict, task: str) -> dict:
    """The problem as the API lists it, or {}. For students it is there only while they can practise it:
    not before it opens, and not before a contest with it is over."""
    return next((t for t in api(cfg, "GET", "/tasks")["tasks"] if t["id"] == task), {})


def _check_version(task: str, mine: str, newest: str):
    if mine != newest:
        sys.exit(f"A newer version of this problem is out. Run `pandai get {task}` in the folder above this one "
                 "(it leaves your solution alone), then try again.")


def _hidden_inputs(cfg: dict, task: str, version: str) -> dict:
    for _ in range(20):
        try:
            link = api(cfg, "POST", f"/tasks/{urllib.parse.quote(task)}/hidden-inputs-link")
            break
        except ApiError as e:
            if e.status != 503:
                raise
            print(f"{e} (trying again)")  # the first request for a problem prepares the file
            time.sleep(15)
    else:
        sys.exit("the hidden inputs are still not ready; try again later")
    _check_version(task, version, link["version"])
    return link


def _unpack_inputs(link: dict, dest: Path) -> dict[str, Path]:
    with tempfile.TemporaryFile() as f:  # never has a name on disk (macOS, Linux)
        download(link["url"], f)
        with zipfile.ZipFile(f) as z:
            for info in z.infolist():
                if info.filename.split("/")[0] in link["splits"]:
                    z.extract(info, dest)
    return {s: dest / s for s in link["splits"]}


def evaluate(a):
    kit, entry, manifest = find_kit(a.target)
    cfg = load_config()
    practise(cfg, kit, entry, manifest, _listed(cfg, manifest["task"]))


def practise(cfg: dict, kit: Path, entry: Path, manifest: dict, listed: dict, wait=True):
    """Runs the solution here and puts it on the website with its score.

    It runs on the hidden inputs, which are deleted as soon as the grader has read them, before the
    solution starts. Its outputs go along with the file, and the judge scores them: it has the labels.
    In an interactive problem the hidden data is the answer, so nobody gets it: that one runs on the
    public dev split and is scored here.
    The judge's time and memory limits hold here too: a run that passes one is stopped. A computer with fewer
    cores than the judge gets more time (watch.time_limit)."""
    from grader import local, verdicts, watch
    from grader.sandbox import outputs_io

    task, interactive = manifest["task"], listed.get("interactive", False)
    grader, public = kit / ".icaic" / "grader.py", kit / "data" / "public"
    limit = watch.time_limit(manifest["time_limit_s"])
    if note := watch.time_text(manifest["time_limit_s"]):
        print(note)
    code = entry.read_bytes()  # what runs now is what is sent, also if the file changes meanwhile
    with private_folder() as tmp:
        if interactive:
            _check_version(task, manifest["version"], listed["version"])
            inputs = {"dev": public / "dev" / "inputs"}
            print(f"Running {entry.name} on the public data ...", flush=True)
        else:
            link = _hidden_inputs(cfg, task, manifest["version"])
            inputs = _unpack_inputs(link, tmp / "inputs")
            *most, last = link["splits"]
            print(f"Running {entry.name} on the hidden {', '.join(most)} and {last} inputs ...", flush=True)
        print(f"It is stopped after {limit}s or at {watch.memory_limit_mb() / 1024:.0f} GB of memory.", flush=True)
        run = local.run_harness(grader, entry, public, inputs, tmp / "out", time_limit=limit, show_output=True,
                                interactive=interactive,
                                delete_inputs=not interactive)  # the public ones are the student's own files
        verdict, result = verdicts.classify(run)
        if verdict == "OK" and interactive:
            dev = verdicts.judge_split(verdicts.load_grader(grader), tmp / "out" / "outputs", "dev", public / "dev" / "labels")
            verdict, result["error"] = dev["verdict"], dev["error"]
        if verdict != "OK":
            why = (f"stopped: {watch.memory_text()}" if run.oom else
                   f"stopped: it ran longer than {limit}s" if verdict == "TLE" else
                   f"error: {result.get('error') or 'the process died (out of memory?)'}")
            print(f"verdict: {verdict}\n{why}")
            if result.get("traceback"):
                print(result["traceback"])
            sys.exit("Nothing was uploaded; this run does not count.")
        peak = result.get("peak_rss_mb")
        print(f"Done in {result['wall_s']:.1f}s of {limit}s" + (f", {peak:.0f} MB" if peak else "")
              + " on this computer. Sending it to the website ...")
        file = tmp / manifest["entry"]
        file.write_bytes(code)
        if not interactive:
            file = outputs_io.pack(tmp / "out" / "outputs", link["splits"], tmp / "practice.zip", file)
        slot = api(cfg, "POST", f"/tasks/{urllib.parse.quote(task)}/predictions", {
            "version": manifest["version"], "size_bytes": file.stat().st_size,
            "sha256": hashlib.sha256(file.read_bytes()).hexdigest(), "wall_s": result["wall_s"], "peak_mb": peak,
            "dev_score": dev["raw"] if interactive else None})
        upload(slot, file)
        api(cfg, "POST", f"/submissions/{slot['id']}/submit")
    if wait:
        show(cfg, slot["id"])
    print("It is on the website, under Submissions.")
    if slot.get("note"):  # a virtual mock is on
        print(slot["note"])


# --- mocks and results ---------------------------------------------------------------------

def submit(a):
    """The judge runs files only during a contest, or for a problem setter who tests a problem."""
    kit, entry, manifest = find_kit(a.target)
    cfg = load_config()
    if a.contest is None and (listed := _listed(cfg, manifest["task"])) and api(cfg, "GET", "/me")["role"] == "student":
        print("No contest with this problem is running, so this is practice.")
        return practise(cfg, kit, entry, manifest, listed, wait=not a.no_wait)
    data = entry.read_bytes()
    try:
        slot = api(cfg, "POST", "/submissions", {
            "task_id": manifest["task"], "contest_id": a.contest, "filename": entry.name,
            "size_bytes": len(data), "sha256": hashlib.sha256(data).hexdigest()})
    except ApiError as e:
        if "virtual mock is on" not in str(e):  # only problem setters get here in one
            raise
        print("Your virtual mock is on, so your solution runs on this computer, as everybody's does.")
        return practise(cfg, kit, entry, manifest, listed, wait=not a.no_wait)
    upload(slot, entry)
    api(cfg, "POST", f"/submissions/{slot['id']}/submit")
    left = "" if slot["left"] is None else f" {slot['left']} left for this problem."
    print(f"Submitted {entry.name}.{left}")
    if a.no_wait:
        return print(f"See the result on the website or with `pandai result {slot['id']}`.")
    show(cfg, slot["id"])


def result(a):
    show(load_config(), a.submission_id)


def show(cfg: dict, sid: str):
    """Wait for a submission's verdict and print it."""
    said = None
    while (r := api(cfg, "GET", f"/submissions/{sid}"))["status"] != "done":
        if r["status"] != said:
            said = r["status"]
            print("\nWaiting: grading is paused or the judge is busy; it starts by itself" if said == "queued"
                  else "Scoring" if r["kind"] == "predictions" else "Grading", end="", flush=True)
        print(".", end="", flush=True)
        time.sleep(2 if r["kind"] == "predictions" else 5)
    print()
    counted = "" if r["counted"] else "  (the judge failed: not counted, submit again)"
    took = f"   {r['wall_s']:.1f}s" + (" on your computer" if r["kind"] == "predictions" else "") if r.get("wall_s") else ""
    print(f"verdict: {r['verdict']}{took}{counted}")
    for split in ("dev", "prevalidation", "validation", "test"):
        if s := r["splits"].get(split):
            score = "" if s.get("raw") is None else f"{s['raw']:.6f}"
            print(f"  {split:<14} {s['verdict']:<6}{score}")
    for text in (r.get("error"), r.get("traceback")):
        if text:
            print(f"\n{text}")


def status(a):
    rows = api(load_config(), "GET", f"/submissions?limit={a.n}")["submissions"]
    if not rows:
        return print("No submissions yet.")
    print(f"{'when (UTC)':<18}{'problem':<26}{'where':<12}{'verdict':<10}{'score':<14}id")
    for r in rows:
        where = f"contest {r['contest_id']}" if r["contest_id"] else "practice" if r["kind"] == "predictions" else "test run"
        raw = (r["splits"].get("validation") or r["splits"].get("dev") or {}).get("raw")
        print(f"{r['received_at'][:16].replace('T', ' '):<18}{r['task_id']:<26}{where:<12}"
              f"{r['verdict'] or r['status']:<10}{'' if raw is None else f'{raw:.6f}':<14}{r['id']}")
