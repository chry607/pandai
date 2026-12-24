"""Runs ONE submission against a task's grader.py. The same file runs inside the Modal
sandbox, in grader.local and in a student's check.py, so local and graded behaviour match.

    python -I harness.py --grader grader.py --entry solution.py|solution.ipynb \
        --public data/public --split validation=/path/inputs [--split ...] \
        --packages numpy==2.5.5,... --out out/ [--time-limit 900] [--delete-inputs] [--interactive]

Writes out/result.json and out/outputs/<split>.{npz,json}. result.json is UNTRUSTED: the
student's code runs in this process and could overwrite it, so the judge outside never
lets it claim anything better than what the outputs themselves prove.

--interactive is for problems whose hidden inputs are the answer, like a map to explore. The grader
and those inputs stay in this process and the solution runs in one of its own (class Solution), on the
judge as a user who can read neither this process nor its files.

--packages is the contest's list. Other packages can't be imported, installed or not (ContestPackages).

--delete-inputs is for practice on a student's machine, where the caller passes a temporary copy
of the hidden inputs: the grader reads them, then the files are deleted, and only then does the
student's code start.

Stdlib + numpy only. Also runs on Windows (no time limit or memory figure there).
"""
import argparse
import base64
import contextlib
import ctypes
import functools
import importlib.util
import itertools
import json
import os
import pickle
import queue
import re
import shutil
import signal
import subprocess
import sys
import threading
import time
import traceback
import types
from importlib import metadata
from importlib.machinery import PathFinder
from pathlib import Path

try:
    import resource
except ImportError:  # Windows
    resource = None

START = time.monotonic()
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import numpy as np  # noqa: E402
import outputs_io  # noqa: E402


class TimeLimitExceeded(BaseException):
    """BaseException, so a student's `except Exception` does not swallow it."""


class PresentationError(Exception):
    """The submission's interface or output is malformed (verdict PE)."""


def _alarm(signum, frame):
    raise TimeLimitExceeded()


def set_alarm(seconds):
    """Raise TimeLimitExceeded after this many seconds; 0 cancels. Windows has no such timer."""
    if hasattr(signal, "setitimer"):
        signal.signal(signal.SIGALRM, _alarm)
        signal.setitimer(signal.ITIMER_REAL, seconds)


def share_openmp():
    """On a Mac, PyTorch, scikit-learn, LightGBM and XGBoost each load their own copy of the same threading
    library, and with two of them at work Python crashes or hangs. Start again with PyTorch's copy for all.
    It has to be set before Python starts; the second variable is there to do this only once."""
    torch = PathFinder.find_spec("torch") if sys.platform == "darwin" else None
    if torch and torch.origin and "ICAIC_RESTARTED" not in os.environ:
        os.environ |= {"DYLD_LIBRARY_PATH": str(Path(torch.origin).parent / "lib"), "ICAIC_RESTARTED": "1"}
        os.execv(sys.executable, sys.orig_argv)


def package_key(name):
    return re.sub(r"[-_.]+", "-", name or "").lower()


class ContestPackages:
    """Takes the place of Python's own module finder and shows only what the judge has: the listed
    packages and what those need. Anything else that is installed can't be found, as on the judge,
    neither by the solution nor by a library that looks for optional extras."""

    SAME_AS_LISTED = ("opencv-python", "opencv-contrib-python", "opencv-contrib-python-headless")  # all are cv2

    def __init__(self, pins):
        dists = list(metadata.distributions())
        installed = {package_key(d.name): d for d in reversed(dists)}  # the first on the path is the one imported
        self.other_versions = [
            f"{name} {want} (here {have})" for name, want in pins.items()
            if (d := installed.get(package_key(name))) and (have := d.version.partition("+")[0]) != want]

        needed, todo = set(), [(package_key(name), "") for name in (*pins, *self.SAME_AS_LISTED)]
        while todo:  # (package, extra): what it always needs, and what each extra asked for adds
            package, extra = todo.pop()
            if (package, extra) in needed or package not in installed:
                continue
            needed.add((package, extra))
            for line in installed[package].requires or []:
                only_for = re.findall(r"extra\s*==\s*['\"]([^'\"]+)", line)
                if extra in ([package_key(e) for e in only_for] or [""]):
                    name, extras = re.match(r"([\w.-]+)\s*(?:\[(.*?)\])?", line).groups()
                    todo += [(package_key(name), package_key(e.strip())) for e in ["", *(extras or "").split(",")]]
        self.names = {package for package, _ in needed}

        self.hidden_files = set()
        for d in dists:
            if package_key(d.name) not in self.names:
                folder = str(d.locate_file("")) + os.sep
                self.hidden_files |= {folder + line.split(",")[0].replace("/", os.sep)
                                      for line in (d.read_text("RECORD") or "").splitlines()}

    def find_spec(self, name, path=None, target=None):
        spec = PathFinder.find_spec(name, path, target)
        return None if spec and spec.origin in self.hidden_files else spec

    def find_distributions(self, *args, **kwargs):
        return (d for d in PathFinder.find_distributions(*args, **kwargs) if package_key(d.name) in self.names)

    def invalidate_caches(self):
        PathFinder.invalidate_caches()

    def import_failed(self, exc):
        found = exc.name and PathFinder.find_spec(exc.name.partition(".")[0])
        why = " (it is installed here, but it isn't a contest package)" if found and found.origin in self.hidden_files else ""
        return PresentationError(f"import failed: {exc}{why}")


def load_module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def load_notebook(path):
    """Code cells, in order, executed into one module named `solution`.
    `%`/`!` lines and `%%` cells are skipped (no Jupyter in the image)."""
    nb = json.loads(Path(path).read_text())
    module = types.ModuleType("solution")
    module.__file__ = str(path)
    sys.modules["solution"] = module
    skipped = []
    cells = [c for c in nb.get("cells", []) if c.get("cell_type") == "code"]
    for n, cell in enumerate(cells, start=1):
        src = cell.get("source", "")
        src = "".join(src) if isinstance(src, list) else src
        if src.lstrip().startswith("%%"):
            skipped.append(f"cell {n}: whole cell ({src.lstrip().splitlines()[0]})")
            continue
        lines = []
        for i, line in enumerate(src.splitlines(), start=1):
            if line.lstrip().startswith(("%", "!")):
                skipped.append(f"cell {n} line {i}: {line.strip()}")
                lines.append("")  # keep line numbers stable for tracebacks
            else:
                lines.append(line)
        exec(compile("\n".join(lines), f"solution.ipynb:cell {n}", "exec"), module.__dict__)
    return module, skipped


def load_entry(path):
    path = Path(path)
    sys.path.insert(1, str(path.parent))  # helper files next to the entry; harness dir stays first
    if path.suffix == ".ipynb":
        return load_notebook(path)
    return load_module("solution", path), []


def peak_rss_mb(whose):
    if resource is None:
        return None
    rss = resource.getrusage(getattr(resource, whose)).ru_maxrss
    return round(rss / 2**20 if sys.platform == "darwin" else rss / 2**10, 1)  # bytes on macOS, KiB on Linux


def is_missing_entry_point(exc, solution):
    return isinstance(exc, AttributeError) and getattr(exc, "obj", None) is solution


def students_traceback(exc):
    """With --interactive, the one of the solution's process if the error comes from there."""
    return getattr(exc.__cause__ or exc, "solution_traceback", None) or traceback.format_exc()


# --- interactive problems: the grader's side ---------------------------------------------

class SolutionError(Exception):
    """What the student's code raised in its own process. The one raised here has that exception's name."""


class SolutionEnded(BaseException):
    """The solution's process is gone. BaseException: a grader that forgives an error in one episode
    must not play the next ones without a solution."""


class Remote:
    """Something in the solution's process: its module, a class or function of it, or an object one of them
    returned. The grader calls it, reads its attributes and passes it back like the thing itself."""

    def __init__(self, process, number, kind="module"):
        self._process, self._number, self._kind, self._methods = process, number, kind, set()

    def __getattr__(self, name):
        if name not in self._methods:  # asked once: a method is then called without looking it up first
            answer = self._process.ask(self, name)
            if answer is not METHOD:
                return answer
            self._methods.add(name)
        return functools.partial(self._call, name)

    def _call(self, name, *args, **kwargs):
        return self._process.ask(self, name, args, kwargs)

    def __call__(self, *args, **kwargs):
        return self._process.ask(self, None, args, kwargs)

    def __reduce__(self):
        return kept, (self._number,)  # as an argument, it arrives as the thing itself

    def __repr__(self):
        return f"<{self._kind} in the solution>"

    def __del__(self):
        self._process.dropped.append(self._number)


METHOD = object()


class SolutionProcess:
    """Runs the solution beside the grader. Calls go there pickled. What comes back is JSON, never pickle:
    the student's code writes it, and it must not be able to run anything in this process."""

    def __init__(self, entry, user=None):
        """user: whom the solution runs as, on the judge. It owns its folder, and nothing else here."""
        as_user = {}
        if user:
            import pwd
            uid, gid = pwd.getpwnam(user)[2:4]
            for path in (entry, entry.parent):
                os.chown(path, uid, gid)
            as_user = {"user": uid, "group": gid, "extra_groups": [], "env": os.environ | {"HOME": str(entry.parent)}}
        self.process = subprocess.Popen([sys.executable, "-I", __file__, *sys.argv[1:], "--serve"],
                                        stdin=subprocess.PIPE, stdout=subprocess.PIPE, **as_user)
        self.dropped, self.lock = [], threading.Lock()

    def load(self):
        """Like load_entry."""
        return Remote(self, 0), self._answer(None, None)

    def ask(self, remote, name, args=None, kwargs=None):
        """Call the thing, or its attribute of that name. Without args: read that attribute."""
        with self.lock:
            dropped, self.dropped = self.dropped, []
            call = pickle.dumps((dropped, remote._number, name, args, kwargs))
            with contextlib.suppress(OSError):  # it is gone: _answer says why
                send(self.process.stdin, call)
            return self._answer(remote, name)

    def _answer(self, remote, name):
        try:
            data = receive(self.process.stdout, outputs_io.MAX_BYTES)
            answer = data and json.loads(data)
            value = self._value(answer["value"]) if answer and "value" in answer else None
        except Exception as exc:  # noqa: BLE001 - the student's code wrote this
            raise SolutionEnded(f"the solution's answer can't be read: {exc}") from exc
        if not answer:
            code = self.process.wait()
            if code == -9:  # killed, most likely for its memory: end the same way, as without a second process
                os._exit(137)
            raise SolutionEnded(f"the solution's process ended by itself (exit code {code})")
        if "value" in answer:
            return value
        if "method" in answer:
            return METHOD
        if "missing" in answer:
            raise AttributeError(f"{remote!r} has no {name!r}", name=name, obj=remote)
        base = ImportError if "module" in answer else SolutionEnded if answer["fatal"] else SolutionError
        exc = type(answer["error"], (base,), {})(answer["text"])
        exc.solution_traceback = answer["traceback"]
        if base is ImportError:
            exc.name = answer["module"]
        raise exc

    def _value(self, v):
        """The other way round of `plain`."""
        if isinstance(v, list):
            return [self._value(x) for x in v]
        if not isinstance(v, dict):
            return v
        (kind, content), = v.items()
        if kind == "object":
            return Remote(self, *content)
        if kind == "array":
            dtype, shape, data = content
            return np.frombuffer(bytearray(base64.b64decode(data)), dtype).reshape(shape)[()]
        if kind == "dict":
            return {self._value(k): self._value(x) for k, x in content}
        return {"tuple": tuple, "set": set}[kind](self._value(content))

    def close(self):
        self.process.kill()
        self.process.wait()


# --- interactive problems: the solution's side -------------------------------------------

KEPT = {}  # what the grader holds a Remote of, by number
NUMBERS = itertools.count(1)


def kept(number):
    return KEPT[number]


def plain(value):
    """Plain data and NumPy arrays as JSON. Anything else stays here, and the grader gets a Remote."""
    if hasattr(value, "detach"):  # a PyTorch tensor
        value = value.detach().cpu().numpy()
    if isinstance(value, (np.ndarray, np.generic)):
        if value.dtype.hasobject:
            raise TypeError("object arrays are not allowed; return numbers or strings")
        return {"array": [value.dtype.str, value.shape, base64.b64encode(value.tobytes()).decode()]}
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, dict):
        return {"dict": [[plain(k), plain(v)] for k, v in value.items()]}
    if isinstance(value, (list, tuple, set)):
        items = [plain(v) for v in value]
        return items if isinstance(value, list) else {"tuple" if isinstance(value, tuple) else "set": items}
    number = next(NUMBERS)
    KEPT[number] = value
    return {"object": [number, type(value).__name__]}


def serve(args):
    """The solution's process: load the entry, then do what the grader's Remotes ask for."""
    if sys.platform == "linux":
        ctypes.CDLL(None).prctl(38, 1, 0, 0, 0)  # PR_SET_NO_NEW_PRIVS: no setuid program changes who it is
    signal.signal(signal.SIGINT, signal.SIG_IGN)  # Ctrl-C ends the grader, and that ends this
    calls, answers = os.fdopen(os.dup(0), "rb"), os.fdopen(os.dup(1), "wb")
    os.dup2(os.open(os.devnull, os.O_RDONLY), 0)
    os.dup2(2, 1)  # what the solution prints must not get between the answers
    sys.stdout.reconfigure(line_buffering=True)
    inbox = queue.SimpleQueue()

    def listen():
        while data := receive(calls):
            inbox.put(data)
        os._exit(0)  # the grader has finished or is gone, whatever the solution is still doing

    threading.Thread(target=listen, daemon=True).start()

    # The grader's own classes can be arguments. Its file is read when the first one arrives.
    spec = importlib.util.spec_from_file_location("task_grader", args.grader)
    spec.loader = importlib.util.LazyLoader(spec.loader)
    sys.modules["task_grader"] = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(sys.modules["task_grader"])

    def load():
        KEPT[0], skipped = load_entry(args.entry)
        return {"value": skipped}

    def call():
        dropped, number, name, positional, named = pickle.loads(inbox.get())
        for n in dropped:
            KEPT.pop(n, None)
        thing = KEPT[number]
        if name is not None:
            if not hasattr(thing, name):
                return {"missing": True}
            thing = getattr(thing, name)
        if positional is not None:
            return {"value": plain(thing(*positional, **named))}
        return {"method": True} if isinstance(thing, types.MethodType) else {"value": plain(thing)}

    work = load
    while True:
        try:
            answer = json.dumps(work())
        except BaseException as exc:  # noqa: BLE001 - whatever the student's code raised
            answer = {"error": type(exc).__name__, "text": str(exc), "traceback": traceback.format_exc(),
                      "fatal": not isinstance(exc, Exception)}
            answer = json.dumps(answer | ({"module": exc.name} if isinstance(exc, ImportError) else {}))
        send(answers, answer.encode())
        work = call


def send(stream, data: bytes):
    stream.write(len(data).to_bytes(8, "big") + data)
    stream.flush()


def receive(stream, limit=None) -> bytes | None:
    """The next message, or None when there are no more."""
    size = int.from_bytes(stream.read(8), "big")
    if limit and size > limit:
        raise ValueError(f"it is larger than {limit // 2**20} MB")
    data = stream.read(size)
    return data if size and len(data) == size else None


def main():
    share_openmp()
    ap = argparse.ArgumentParser()
    ap.add_argument("--grader", required=True)
    ap.add_argument("--entry", required=True)
    ap.add_argument("--public", required=True)
    ap.add_argument("--split", action="append", default=[], help="name=inputs_dir")
    ap.add_argument("--packages", required=True, help="the contest's packages: name==version,name==version")
    ap.add_argument("--out", required=True)
    ap.add_argument("--time-limit", type=float, default=0, help="seconds; 0 = none")
    ap.add_argument("--delete-inputs", action="store_true",
                    help="delete every --split folder once the grader has read it")
    ap.add_argument("--interactive", action="store_true", help="run the solution in a process of its own")
    ap.add_argument("--user", help="with --interactive: whom the solution runs as")
    ap.add_argument("--serve", action="store_true", help=argparse.SUPPRESS)  # this is the solution's process
    args = ap.parse_args()

    os.environ["MPLBACKEND"] = "Agg"  # a notebook sets its own, which the judge doesn't have
    packages = ContestPackages(dict(pin.split("==") for pin in args.packages.split(",")))
    sys.meta_path[sys.meta_path.index(PathFinder)] = packages
    if args.serve:
        serve(args)

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    splits = dict(s.split("=", 1) for s in args.split)
    result = {"status": "re", "error": None, "traceback": None, "skipped": []}
    process = None
    if args.time_limit:
        set_alarm(max(0.01, args.time_limit - (time.monotonic() - START)))
    if packages.other_versions:
        print("warning: the judge has other versions, so scores may differ a little:",
              ", ".join(packages.other_versions), file=sys.stderr, flush=True)
    stage = "grader"
    try:
        grader = load_module("task_grader", args.grader)
        inputs = grader.load_inputs({k: Path(v) for k, v in splits.items()}, Path(args.public))
        if args.delete_inputs:
            for folder in splits.values():
                shutil.rmtree(folder, ignore_errors=True)  # the caller deletes what is left

        stage = "entry"
        try:
            if args.interactive:
                process = SolutionProcess(Path(args.entry), args.user)
            solution, result["skipped"] = process.load() if process else load_entry(args.entry)
        except ImportError as exc:
            raise packages.import_failed(exc) from exc

        stage = "run"
        try:
            outputs = grader.run(solution, inputs)
        except ImportError as exc:
            raise packages.import_failed(exc) from exc
        except AttributeError as exc:
            if is_missing_entry_point(exc, solution):
                raise PresentationError(f"missing entry point: {exc.name}") from exc
            raise
        set_alarm(0)

        stage = "validate"
        if not isinstance(outputs, dict) or set(outputs) != set(splits):
            raise PresentationError(f"grader.run must return outputs for splits {sorted(splits)}")
        for split, value in outputs.items():
            try:
                grader.validate(value)
                outputs_io.save(split, value, out / "outputs")
            except Exception as exc:
                raise PresentationError(f"{split}: {exc}") from exc
        result["status"] = "ok"
    except TimeLimitExceeded:
        result.update(status="tle", error="time limit exceeded")
    except PresentationError as exc:
        result.update(status="pe", error=str(exc), traceback=students_traceback(exc))
    except BaseException as exc:  # noqa: BLE001 - anything else the submission raised
        result.update(status="re", error=f"{type(exc).__name__}: {exc}", traceback=students_traceback(exc))
    finally:
        set_alarm(0)
        if process:
            process.close()
    result.update(stage=stage, wall_s=round(time.monotonic() - START, 3),
                  peak_rss_mb=peak_rss_mb("RUSAGE_CHILDREN" if process else "RUSAGE_SELF"))
    (out / "result.json").write_text(json.dumps(result))


if __name__ == "__main__":
    main()
