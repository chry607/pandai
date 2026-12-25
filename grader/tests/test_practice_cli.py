"""`pandai get / test / submit` end to end, against a small fake of the API and storage."""
import hashlib
import http.server
import io
import json
import os
import signal
import subprocess
import sys
import tempfile
import threading
import time
import zipfile
from pathlib import Path

import pytest

from grader import kit, taskpkg, verdicts
from grader.tests import TASK, needs_data

ROOT = Path(__file__).resolve().parents[2]
SPLITS = ["prevalidation", "validation"]
GOOD = (TASK / "reference.py").read_text()

pytestmark = needs_data


class Platform(http.server.ThreadingHTTPServer):
    """The API's practice endpoints and a bucket, scoring uploads with the real judge_upload."""

    def __init__(self, tmp: Path):
        super().__init__(("127.0.0.1", 0), Handler)
        self.version, self.not_ready, self.log, self.uploads = "0" * 16, 0, [], {}
        self.role, self.in_contest, self.interactive, self.virtual = "student", False, False, False
        self.base = f"http://127.0.0.1:{self.server_address[1]}"
        kit.zip_kit(kit.build_kit(TASK, tmp / "kit" / "tabular-demo", self.version), tmp / "kit.zip")
        self.kit = (tmp / "kit.zip").read_bytes()
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            for s in SPLITS:
                for p in taskpkg.files(TASK / "data" / "private" / s / "inputs"):
                    z.write(p, f"{s}/{p.name}")
        self.inputs = buf.getvalue()
        threading.Thread(target=self.serve_forever, daemon=True).start()


class Handler(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def answer(self, body, status=200):
        raw = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def body(self):
        return self.rfile.read(int(self.headers.get("Content-Length", 0)))

    def do_GET(self):
        s = self.server
        if self.path == "/kit.zip":
            return self.answer(s.kit)
        if self.path == "/inputs.zip":
            return self.answer(s.inputs)
        if self.path == "/me":
            return self.answer({"role": s.role, "name": "Ana", "email": "ana@example.com"})
        if self.path == "/tasks":                      # a student doesn't see a problem that is in a contest
            shown = s.role != "student" or not s.in_contest
            return self.answer({"tasks": [{"id": "tabular-demo", "version": s.version, "interactive": s.interactive}] * shown})
        if self.path == "/tasks/tabular-demo":
            spec = taskpkg.load_spec(TASK).model_dump()
            return self.answer({"id": "tabular-demo", "title": "Tabular demo", "version": s.version, "spec": spec,
                                "contest_id": None, "hf_repo": "x/y", "hf_revision": "r", "kit_zip": s.base + "/kit.zip"})
        if self.path.startswith("/submissions/") and s.interactive:
            dev = {"verdict": "OK", "raw": s.log[0][1]["dev_score"], "error": None}
            return self.answer({"status": "done", "kind": "predictions", "verdict": "OK", "splits": {"dev": dev},
                                "counted": True, "error": None, "wall_s": 1.0})
        if self.path.startswith("/submissions/"):
            with tempfile.TemporaryDirectory() as tmp:
                z = Path(tmp) / "p.zip"
                z.write_bytes(s.uploads["sub"])
                j = verdicts.judge_upload(z, TASK / "grader.py",
                                          {x: TASK / "data" / "private" / x / "labels" for x in SPLITS})
            return self.answer({"status": "done", "kind": "predictions", "verdict": j.verdict, "splits": j.splits,
                                "counted": True, "error": j.error, "wall_s": 1.0})
        self.answer({"detail": "nothing here"}, 404)

    def do_POST(self):
        s, body = self.server, self.body()
        s.log.append((self.path, json.loads(body) if body and body != b"null" else None))
        if self.path.endswith("/hidden-inputs-link"):
            if s.not_ready:
                s.not_ready -= 1
                return self.answer({"detail": "this is still being prepared"}, 503)
            return self.answer({"version": s.version, "splits": SPLITS, "url": s.base + "/inputs.zip"})
        if self.path == "/submissions" and s.virtual:
            return self.answer({"detail": "your virtual mock is on: `pandai submit` runs your solution on your own computer"}, 409)
        if self.path.endswith("/predictions") or self.path == "/submissions":
            return self.answer({"id": "sub", "left": 29, "upload_url": s.base + "/put", "headers": {"Content-Type": "application/zip"}})
        self.answer({"id": "sub", "status": "running"})

    def do_PUT(self):
        self.server.uploads["sub"] = self.body()
        self.answer(b"")


@pytest.fixture
def platform(tmp_path):
    p = Platform(tmp_path)
    yield p
    p.shutdown()


def env(platform, tmp_path):
    (tmp_path / "temp").mkdir(exist_ok=True)
    return os.environ | {"PYTHONPATH": f"{ROOT}:{ROOT / 'cli'}", "HOME": str(tmp_path), "TMPDIR": str(tmp_path / "temp"),
                         "PANDAI_API": platform.base, "PANDAI_TOKEN": "icaic_test", "PANDAI_CONFIG": str(tmp_path / "c.json")}


def pandai(platform, tmp_path, *args, cwd=None):
    return subprocess.run([sys.executable, "-m", "icaic_cli.main", *args], cwd=cwd or tmp_path, capture_output=True,
                          text=True, env=env(platform, tmp_path), timeout=120)


@pytest.fixture
def folder(platform, tmp_path):
    """A downloaded kit with a working solution in it."""
    r = pandai(platform, tmp_path, "get", "tabular-demo")
    assert r.returncode == 0, r.stderr
    (tmp_path / "tabular-demo" / "solution.py").write_text(GOOD)
    return tmp_path / "tabular-demo"


def leftovers(tmp_path):
    return [p.name for p in (tmp_path / "temp").iterdir()]


def test_get_test_and_evaluate(platform, tmp_path, folder):
    r = pandai(platform, tmp_path, "test", cwd=folder)
    assert r.returncode == 0 and "verdict: OK" in r.stdout, r.stdout + r.stderr
    r = pandai(platform, tmp_path, "evaluate", cwd=folder / "data")          # from anywhere inside the folder
    assert r.returncode == 0, r.stdout + r.stderr
    from grader import local
    graded = local.run(TASK, TASK / "reference.py").splits["validation"]["raw"]
    assert f"validation     OK    {graded:.6f}" in r.stdout                  # same score as a graded run
    assert "It is on the website" in r.stdout and "left" not in r.stdout     # practice has no limit
    _, sent = platform.log[1]
    assert sent["sha256"] == hashlib.sha256(platform.uploads["sub"]).hexdigest() and sent["wall_s"] > 0
    assert leftovers(tmp_path) == []


def test_submit_outside_a_contest_is_practice(platform, tmp_path, folder):
    r = pandai(platform, tmp_path, "submit", cwd=folder)
    assert r.returncode == 0 and "this is practice" in r.stdout and "validation     OK" in r.stdout, r.stdout + r.stderr
    assert platform.log[1][0] == "/tasks/tabular-demo/predictions" and platform.log[1][1]["dev_score"] is None
    with zipfile.ZipFile(io.BytesIO(platform.uploads["sub"])) as z:                # the file goes along
        assert sorted(z.namelist()) == ["prevalidation.npz", "solution.py", "validation.npz"]
        assert z.read("solution.py") == GOOD.encode()


def test_an_interactive_problem_is_scored_here_on_the_public_data(platform, tmp_path, folder):
    platform.interactive = True
    data = {p: p.read_bytes() for p in folder.rglob("*") if p.is_file() and p.suffix != ".pyc"}
    tested = pandai(platform, tmp_path, "test", cwd=folder).stdout
    r = pandai(platform, tmp_path, "submit", cwd=folder)
    assert r.returncode == 0, r.stdout + r.stderr
    path, sent = platform.log[0]
    assert path == "/tasks/tabular-demo/predictions"                                # never asks for the hidden inputs
    score = f"{sent['dev_score']:.6f}"
    assert score in tested and f"dev            OK    {score}" in r.stdout
    assert platform.uploads["sub"] == GOOD.encode()
    assert {p: p.read_bytes() for p in data} == data                                # hidden inputs are deleted, these never
    (folder / "solution.py").write_text(GOOD.replace("def predict", "def predicted"))
    platform.log.clear()
    r = pandai(platform, tmp_path, "submit", cwd=folder)
    assert r.returncode != 0 and "verdict: PE" in r.stdout and platform.log == []
    platform.version = "1" * 16
    assert "pandai get tabular-demo" in pandai(platform, tmp_path, "submit", cwd=folder).stderr
    assert leftovers(tmp_path) == []


def test_the_solution_never_sees_the_hidden_files(platform, tmp_path, folder):
    """It looks for them the way a curious student would: its own arguments, and the temp folder."""
    (folder / "solution.py").write_text("""
import os, sys, tempfile
paths = [a.split("=", 1)[1] for a in sys.argv if "/inputs/" in a]
assert paths, "the harness is started differently now: update this test"
found = [p for p in paths if os.path.exists(p)]
for root, _, files in os.walk(tempfile.gettempdir()):
    found += [os.path.join(root, f) for f in files]
print("FOUND", found, flush=True)
""" + GOOD)
    r = pandai(platform, tmp_path, "evaluate", cwd=folder)
    assert r.returncode == 0 and "FOUND []" in r.stdout, r.stdout + r.stderr


def test_a_failing_solution_uploads_nothing_and_leaves_nothing(platform, tmp_path, folder):
    (folder / "solution.py").write_text(GOOD + "\nraise RuntimeError('oops')\n")
    r = pandai(platform, tmp_path, "evaluate", cwd=folder)
    assert r.returncode != 0 and "verdict: RE" in r.stdout and "oops" in r.stdout
    assert platform.uploads == {} and [p for p, _ in platform.log] == ["/tasks/tabular-demo/hidden-inputs-link"]
    assert leftovers(tmp_path) == []


HOG = """
import pathlib, subprocess, sys
p = subprocess.Popen([sys.executable, "-c", "x = bytearray(b'1') * (900 * 2**20); import time; time.sleep(60)"])
pathlib.Path(PID).write_text(str(p.pid))
p.wait()
"""


@pytest.mark.skipif(sys.platform not in ("linux", "darwin"), reason="memory is not watched on Windows")
@pytest.mark.parametrize("command", ["test", "submit"])
def test_practice_stops_at_the_memory_limit(platform, tmp_path, folder, command):
    """Also when it is a process of the solution's own that takes the memory."""
    (folder / "solution.py").write_text(HOG.replace("PID", repr(str(tmp_path / "pid"))) + GOOD)
    small = "from grader import image; image.MEMORY_MB = 700; from icaic_cli.main import main; main()"
    start = time.monotonic()
    r = subprocess.run([sys.executable, "-c", small, command], cwd=folder, capture_output=True, text=True,
                       env=env(platform, tmp_path), timeout=50)
    assert r.returncode != 0 and "verdict: MLE" in r.stdout + r.stderr and "of memory" in r.stdout + r.stderr, r.stdout + r.stderr
    assert time.monotonic() - start < 45 and platform.uploads == {}
    with pytest.raises(ProcessLookupError):                                  # that process is stopped as well
        os.kill(int((tmp_path / "pid").read_text()), 0)


@pytest.mark.parametrize("command", ["test", "submit"])
def test_practice_stops_at_the_time_limit(platform, tmp_path, folder, command):
    manifest = folder / ".icaic" / "manifest.json"
    manifest.write_text(json.dumps(json.loads(manifest.read_text()) | {"time_limit_s": 8}))
    (folder / "solution.py").write_text(GOOD + "\nwhile True: pass\n")
    r = pandai(platform, tmp_path, command, cwd=folder)
    assert r.returncode != 0 and "verdict: TLE" in r.stdout, r.stdout + r.stderr
    assert platform.uploads == {}


@pytest.mark.skipif(os.name != "posix", reason="POSIX signals")
@pytest.mark.parametrize("how", [signal.SIGINT, signal.SIGTERM, signal.SIGHUP, signal.SIGKILL])
def test_a_stopped_run_leaves_nothing(platform, tmp_path, folder, how):
    started = tmp_path / "started"
    (folder / "solution.py").write_text(f"import pathlib, time\npathlib.Path({str(started)!r}).touch()\ntime.sleep(60)\n")
    p = subprocess.Popen([sys.executable, "-m", "icaic_cli.main", "evaluate"], cwd=folder, env=env(platform, tmp_path),
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True,
                         # As in a terminal, even when this test runs as a shell's background job (Ctrl-C ignored).
                         preexec_fn=lambda: signal.signal(signal.SIGINT, signal.default_int_handler))
    for _ in range(300):
        if started.exists():
            break
        time.sleep(0.1)
    assert started.exists()
    hidden = [f for f in (tmp_path / "temp").rglob("*.csv")]
    assert hidden == []                                                      # gone while the solution still runs
    # A terminal sends Ctrl-C and a hang-up to the whole group; `kill` only to the command.
    (os.killpg if how in (signal.SIGINT, signal.SIGHUP) else os.kill)(p.pid, how)
    p.wait(timeout=20)
    if how == signal.SIGKILL:                                                # nothing can clean up after that ...
        assert len(leftovers(tmp_path)) == 1
        os.killpg(p.pid, signal.SIGKILL)
        (folder / "solution.py").write_text(GOOD)
        assert pandai(platform, tmp_path, "evaluate", cwd=folder).returncode == 0  # ... but the next run
    assert leftovers(tmp_path) == []


def test_an_old_kit_is_refused_and_updated_without_losing_work(platform, tmp_path, folder):
    platform.version = "1" * 16
    r = pandai(platform, tmp_path, "evaluate", cwd=folder)
    assert r.returncode != 0 and "pandai get tabular-demo" in r.stderr and platform.uploads == {}
    kit.zip_kit(kit.build_kit(TASK, tmp_path / "kit2" / "tabular-demo", platform.version), tmp_path / "kit2.zip")
    platform.kit = (tmp_path / "kit2.zip").read_bytes()
    r = pandai(platform, tmp_path, "get", "tabular-demo")
    assert r.returncode == 0 and "was left alone" in r.stdout, r.stdout + r.stderr
    assert (folder / "solution.py").read_text() == GOOD
    assert pandai(platform, tmp_path, "evaluate", cwd=folder).returncode == 0
    assert "up to date" in pandai(platform, tmp_path, "get", "tabular-demo").stdout


@pytest.mark.parametrize("role, in_contest", [("student", True), ("coach", False)])  # a coach tests a problem
def test_the_judge_gets_the_file_as_it_is(platform, tmp_path, folder, role, in_contest):
    platform.role, platform.in_contest = role, in_contest
    r = pandai(platform, tmp_path, "submit", "--no-wait", cwd=folder)
    assert r.returncode == 0 and "29 left" in r.stdout, r.stderr
    path, sent = platform.log[0]
    assert path == "/submissions" and sent["task_id"] == "tabular-demo" and sent["contest_id"] is None
    assert platform.uploads["sub"] == GOOD.encode()


def test_in_a_virtual_mock_a_setters_code_runs_here_too(platform, tmp_path, folder):
    platform.role, platform.virtual = "coach", True
    r = pandai(platform, tmp_path, "submit", cwd=folder)
    assert r.returncode == 0 and "Your virtual mock is on" in r.stdout and "validation     OK" in r.stdout, r.stdout + r.stderr
    assert [p for p, _ in platform.log][:3] == ["/submissions", "/tasks/tabular-demo/hidden-inputs-link", "/tasks/tabular-demo/predictions"]


@pytest.mark.parametrize("cores, limit", [(1, 120), (2, 60), (4, 30), (16, 30)])
def test_a_computer_with_fewer_cores_than_the_judge_gets_more_time(platform, tmp_path, folder, cores, limit):
    manifest = folder / ".icaic" / "manifest.json"
    manifest.write_text(json.dumps(json.loads(manifest.read_text()) | {"time_limit_s": 30}))
    code = f"from grader import watch; watch.cores = lambda: {cores}; from icaic_cli.main import main; main()"
    for command in ("test", "submit"):
        r = subprocess.run([sys.executable, "-c", code, command], cwd=folder, capture_output=True, text=True,
                           env=env(platform, tmp_path), timeout=60)
        assert r.returncode == 0 and f"s of {limit}s" in r.stdout, r.stdout + r.stderr
        assert (f"the time limit here is {limit}s instead of 30s" in r.stdout) == (limit > 30)


NOTEBOOK = """
import sys, types
cells, magics, ran = [], {}, []
shell = types.SimpleNamespace(register_magic_function=lambda f, kind, name: magics.update({name: f}), set_next_input=cells.append,
                              run_cell=ran.append)
sys.modules["IPython"] = types.SimpleNamespace(get_ipython=lambda: shell)
sys.modules["IPython.display"] = types.SimpleNamespace(display=lambda x: print("SHOWN", x[:20]), Markdown=str, Image=None)
import pandai
pandai.start("tabular-demo")
pandai.start("tabular-demo")                 # the first cell is often run twice
assert cells[0] == cells[1] and cells[0].startswith("%%solution\\n") and "def predict(" in cells[0], cells
magics["solution"]("", GOOD)
assert ran == [GOOD]
assert list(pandai.data()["splits"]) == ["dev"] and "target" in pandai.data()["train"]
"""


def test_the_notebook_helper(platform, tmp_path):
    r = subprocess.run([sys.executable, "-c", f"GOOD = {GOOD!r}\n" + NOTEBOOK], cwd=tmp_path, capture_output=True, text=True,
                       env=env(platform, tmp_path), timeout=60)
    assert r.returncode == 0 and "SHOWN # Tabular demo" in r.stdout and "icaic_test" not in r.stdout, r.stdout + r.stderr
    assert (tmp_path / "tabular-demo" / "solution.py").read_text() == GOOD
    r = pandai(platform, tmp_path, "submit", cwd=tmp_path / "tabular-demo")
    assert r.returncode == 0 and "validation     OK" in r.stdout, r.stdout + r.stderr


def test_outside_a_problem_folder(platform, tmp_path):
    r = pandai(platform, tmp_path, "evaluate")
    assert r.returncode != 0 and "pandai get" in r.stderr
    r = pandai(platform, tmp_path, "get", "nope")
    assert r.returncode != 0 and "nothing here" in r.stderr
