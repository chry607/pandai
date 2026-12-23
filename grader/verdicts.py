"""Turn a sandbox run into contest verdicts. Runs OUTSIDE the sandbox (trusted).

The run's result.json is written by a process the student controls, so it can only make a
verdict worse, never better: OK still requires every split's outputs to load safely, pass
validate() again and score to a finite number here.
"""
import importlib.util
import json
import math
import tempfile
from dataclasses import dataclass, field
from pathlib import Path

from grader.sandbox import outputs_io

OK, PE, RE, TLE, MLE, CRASH = "OK", "PE", "RE", "TLE", "MLE", "Crash"


@dataclass
class RunInfo:
    """What the executor (local subprocess or Modal sandbox) observed, from the outside."""
    out_dir: Path                 # holds result.json and outputs/
    timed_out: bool = False       # the executor's own wall-clock limit fired
    oom: bool = False             # killed for memory (sandbox MEMORY_LIMIT, or SIGKILL)
    platform_error: str | None = None  # infrastructure failure: Crash, retried, not counted
    exit_code: int | None = None
    stderr_tail: str = ""


@dataclass
class Judgement:
    verdict: str
    splits: dict = field(default_factory=dict)  # {split: {"verdict", "raw", "error"}}
    error: str | None = None
    traceback: str | None = None
    skipped: list = field(default_factory=list)
    wall_s: float | None = None
    peak_rss_mb: float | None = None


def load_grader(path):
    spec = importlib.util.spec_from_file_location("task_grader", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def classify(run: RunInfo) -> tuple[str, dict]:
    """Verdict of the run as a whole, before scoring."""
    try:
        result = json.loads((Path(run.out_dir) / "result.json").read_text())
    except (OSError, ValueError):
        result = {}
    if run.platform_error:
        return CRASH, result
    if run.oom or run.exit_code in (137, -9):
        return MLE, result
    if run.timed_out or result.get("status") == "tle":
        return TLE, result
    status = {"ok": OK, "pe": PE}.get(result.get("status"), RE)
    return status, result


def judge_split(grader, outputs_dir, split, labels_dir):
    path = outputs_io.find(split, outputs_dir)
    if path is None:
        return {"verdict": PE, "raw": None, "error": f"no outputs for {split}"}
    try:
        outputs = outputs_io.load(path)
        grader.validate(outputs)
        raw = float(grader.score(outputs, Path(labels_dir)))
    except Exception as exc:  # noqa: BLE001 - malformed outputs are the submission's fault
        return {"verdict": PE, "raw": None, "error": f"{type(exc).__name__}: {exc}"}
    if not math.isfinite(raw):
        return {"verdict": PE, "raw": None, "error": f"score is {raw}"}
    return {"verdict": OK, "raw": raw, "error": None}


def judge(run: RunInfo, grader_path, labels: dict[str, Path]) -> Judgement:
    """labels: {split: labels_dir}. Every split must judge OK for an overall OK."""
    verdict, result = classify(run)
    j = Judgement(verdict, error=result.get("error") or run.platform_error,
                  traceback=result.get("traceback"), skipped=result.get("skipped", []),
                  wall_s=result.get("wall_s"), peak_rss_mb=result.get("peak_rss_mb"))
    if j.verdict != OK:
        if j.verdict == MLE:
            j.error = "memory limit exceeded"
        elif j.verdict == TLE:
            j.error = "time limit exceeded"
        elif j.error is None and run.stderr_tail:
            j.error = run.stderr_tail
        return j
    return score_outputs(j, grader_path, Path(run.out_dir) / "outputs", labels)


def score_outputs(j: Judgement, grader_path, outputs_dir, labels: dict[str, Path]) -> Judgement:
    """Fill in every split's score. The same step ends a judged run and a practice upload."""
    grader = load_grader(grader_path)
    j.splits = {s: judge_split(grader, outputs_dir, s, d) for s, d in labels.items()}
    bad = [s for s, r in j.splits.items() if r["verdict"] != OK]
    if bad:
        j.verdict = PE
        j.error = "; ".join(f"{s}: {j.splits[s]['error']}" for s in bad)
    return j


def judge_upload(zip_path, grader_path, labels: dict[str, Path]) -> Judgement:
    """A practice upload: a zip of outputs the student's own machine produced. Every split in
    labels must be there, except test: inputs downloaded while test scores were still hidden
    don't include it. Anything else in the zip is ignored."""
    with tempfile.TemporaryDirectory() as tmp:
        try:
            outputs_io.unpack(zip_path, list(labels), tmp)
        except Exception as exc:  # noqa: BLE001 - not a zip, too large, encrypted, ...
            return Judgement(PE, error=f"could not read the uploaded outputs: {exc}")
        if outputs_io.find("test", tmp) is None:
            labels = {s: d for s, d in labels.items() if s != "test"}
        return score_outputs(Judgement(OK), grader_path, tmp, labels)
