"""The real API with local stand-ins for Modal and R2, for `make demo`. Nothing leaves this computer.

Solutions run in threads through grader.local: the judge's own harness and verdicts, but without
its sandbox, so submit only files you trust here. Uploads and published kits are files in dev/data/.
"""
import dataclasses
import hashlib
import os
import shutil
import tempfile
import urllib.request
import zipfile
from concurrent.futures import Future, ThreadPoolExecutor
from concurrent.futures import TimeoutError as NotYet
from pathlib import Path

from fastapi import HTTPException, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse

import dispatch
import main
import storage
import tasks
import usage
from grader import kit, local, taskpkg, verdicts

ROOT = Path(__file__).resolve().parents[1]
BASE = os.environ.get("API_URL", "http://localhost:8000")
BUCKET, JUDGE = ROOT / "dev" / "data" / "bucket", ROOT / "dev" / "data" / "judge"

app = main.app
usage.start_hourly_sync = lambda: None

# ── R2 ───────────────────────────────────────────────────────────────────────
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:3100"], allow_methods=["*"], allow_headers=["*"])


def _object(key: str) -> Path:
    path = (BUCKET / key).resolve()
    if not path.is_relative_to(BUCKET):
        raise HTTPException(404)
    return path


@app.put("/_bucket/{key:path}")
async def put_object(key: str, request: Request):
    path = _object(key)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(await request.body())
    return Response()


@app.get("/_bucket/{key:path}")
def get_object(key: str, name: str | None = None):
    if not (path := _object(key)).is_file():
        raise HTTPException(404)
    return FileResponse(path, filename=name)


def _chunks(path: Path):
    with open(path, "rb") as f:  # FileNotFoundError on the first read, as in storage.py
        while piece := f.read(2**20):
            yield piece


tasks.kit_url = lambda repo, revision: f"{BASE}/_bucket/kits/{repo.split('/icaic-')[1]}/{revision}/kit.zip"
storage.presign_put = lambda key, size, content_type, expires=0: f"{BASE}/_bucket/{key}"
storage.presign_get = lambda key, expires=0, filename=None: f"{BASE}/_bucket/{key}" + (f"?name={filename}" if filename else "")
storage.size_of = lambda key: _object(key).stat().st_size if _object(key).is_file() else None
storage.chunks = lambda key, size=0: _chunks(_object(key))
storage.read = lambda key: _object(key).read_bytes()
storage.open_file = lambda key, size: open(_object(key), "rb")
storage.delete = lambda key: _object(key).unlink(missing_ok=True)


# ── Modal ────────────────────────────────────────────────────────────────────
def grade(task: str, version: str, files: dict[str, bytes]) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        for name, data in files.items():
            (Path(tmp) / name).write_bytes(data)
        return dataclasses.asdict(local.run(JUDGE / task / version, tmp)) | {"attempts": 1}


def score_predictions(task: str, version: str, splits: list[str], url: str, sha256: str) -> dict:
    package = JUDGE / task / version
    with tempfile.TemporaryDirectory() as tmp:
        zipped = Path(tmp) / "predictions.zip"
        urllib.request.urlretrieve(url, zipped)
        assert hashlib.sha256(zipped.read_bytes()).hexdigest() == sha256
        return dataclasses.asdict(verdicts.judge_upload(
            zipped, package / "grader.py", {s: package / "data" / "private" / s / "labels" for s in splits}))


def export_inputs(task: str, version: str, splits: list[str], url: str) -> None:
    key = url.split("/_bucket/")[1]
    _object(key).parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(_object(key), "w", zipfile.ZIP_DEFLATED) as z:
        for s in splits:
            folder = JUDGE / task / version / "data" / "private" / s / "inputs"
            for p in taskpkg.files(folder):
                z.write(p, f"{s}/{p.relative_to(folder).as_posix()}")


def publish_task(url: str) -> dict:
    with tempfile.TemporaryDirectory() as tmp:
        zipped = Path(tmp) / "package.zip"
        urllib.request.urlretrieve(url, zipped)
        return publish(taskpkg.unpack(zipped, tmp))


def publish(src: Path) -> dict:
    """What grader/runner.py's publisher does, with folders in place of Volumes and Hugging Face."""
    if problems := taskpkg.check_package(src):
        return {"ok": False, "problems": problems}
    spec, version = taskpkg.load_spec(src), taskpkg.version(src)[:16]
    runs = {n: dataclasses.asdict(local.run(src, src / f"{n}{spec.ext}")) for n in ("baseline", "reference")}
    if problems := [f"{n}: {r['verdict']} ({r['error']})" for n, r in runs.items() if r["verdict"] != "OK"]:
        return {"ok": False, "problems": problems, "runs": runs}
    scores = {n: {s: x["raw"] for s, x in r["splits"].items()} for n, r in runs.items()}
    home = JUDGE / spec.id / version
    shutil.rmtree(home, ignore_errors=True)
    home.mkdir(parents=True)
    taskpkg.pack(src, home.with_suffix(".zip"))
    for p in taskpkg.package_files(src):
        (home / p.relative_to(src)).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(p, home / p.relative_to(src))
    with tempfile.TemporaryDirectory() as tmp:
        out = _object(f"kits/{spec.id}/{version}/kit.zip")
        out.parent.mkdir(parents=True, exist_ok=True)
        kit.zip_kit(kit.build_kit(src, Path(tmp) / spec.id, version), out)
    return {"ok": True, "task": spec.id, "version": version, "spec": spec.model_dump(),
            "statement": (src / "statement.md").read_text(), "hf_repo": f"icaic-upd/icaic-{spec.id}",
            "hf_revision": version, "kit_zip": True, "min_by_split": scores["baseline"],
            "sc_by_split": scores["reference"], "reference_wall_s": runs["reference"]["wall_s"]}


FUNCTIONS = {f.__name__: f for f in (grade, score_predictions, export_inputs, publish_task)}
FUNCTIONS["release_kit"] = lambda task: None
_pool = ThreadPoolExecutor(2)
_calls: dict[str, Future] = {}


def spawn(function: str, *args) -> str:
    call_id = f"local-{os.getpid()}-{len(_calls)}"
    _calls[call_id] = _pool.submit(FUNCTIONS[function], *args)
    return call_id


def result(call_id: str, wait_s: float = 0):
    if call_id not in _calls:
        raise dispatch.JudgeFailed("the local judge was restarted")
    try:
        return _calls[call_id].result(wait_s)
    except NotYet:
        return dispatch.RUNNING
    except Exception as exc:  # noqa: BLE001
        raise dispatch.JudgeFailed(f"{type(exc).__name__}: {exc}") from exc


dispatch.spawn, dispatch.result = spawn, result
dispatch.package = lambda task, version: _chunks(JUDGE / task / f"{version}.zip")
