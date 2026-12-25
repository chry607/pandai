"""Runs a command on somebody's own computer and stops it at the judge's limits.

The memory is what the command and every process it started use together, swapped out memory included.
It is looked at from outside, twice a second: a solution that is busy in a library can't watch
itself. On Windows only the time is watched.
"""
import contextlib
import ctypes
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

from grader import image

EVERY_S = 0.5


def memory_limit_mb() -> int:
    """The judge's, or all the memory this computer has, if that is less: past it, it would only swap."""
    try:
        here = os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE") // 2**20
    except (AttributeError, ValueError, OSError):  # Windows
        return image.MEMORY_MB
    return min(image.MEMORY_MB, here)


def cores() -> int:
    """The processor cores this process may use."""
    return len(os.sched_getaffinity(0)) if hasattr(os, "sched_getaffinity") else os.cpu_count() or 1


def time_limit(seconds: float) -> int:
    """The problem's time limit on this computer. With fewer cores than the judge has, it is longer in the
    same measure: a free Colab notebook has two, and its user should get as far as somebody with a fast laptop."""
    return round(seconds * max(1, image.CPUS / cores()))


def time_text(seconds: float) -> str:
    return "" if time_limit(seconds) == seconds else (
        f"This computer has {cores()} processor core{'s' * (cores() > 1)} and the judge {image.CPUS}, so the time limit here is "
        f"{time_limit(seconds)}s instead of {seconds:g}s. In a contest the judge runs your file, and {seconds:g}s counts.")


def memory_text() -> str:
    limit = memory_limit_mb()
    return f"it used more than {limit / 1024:.0f} GB of memory, " + (
        "the judge's limit" if limit == image.MEMORY_MB else
        f"which is all this computer has (the judge has {image.MEMORY_MB // 1024} GB)")


def _status(pid: int) -> dict[str, str]:
    """/proc/<pid>/status on Linux; {} once the process is gone."""
    try:
        return dict(line.split(":", 1) for line in Path(f"/proc/{pid}/status").read_text().splitlines() if ":" in line)
    except OSError:
        return {}


def family(pid: int) -> list[int]:
    """The process and everything it started, directly or not."""
    if sys.platform == "linux":
        parents = {int(p.name): int(_status(int(p.name)).get("PPid", 0)) for p in Path("/proc").iterdir() if p.name.isdigit()}
    else:
        table = subprocess.run(["ps", "-axo", "pid=,ppid="], capture_output=True, text=True).stdout
        parents = dict(map(int, line.split()) for line in table.splitlines())
    found = [pid]
    for p in found:  # grows while it is read
        found += [child for child, parent in parents.items() if parent == p]
    return found


def _kb(text: str) -> int:
    return int(text.split()[0])


def _linux_mb(pids: list[int]) -> float:
    states = [_status(p) for p in pids]
    total = sum(_kb(s.get("VmRSS", "0")) + _kb(s.get("VmSwap", "0")) for s in states) / 1024
    if total <= memory_limit_mb():
        return total
    shared_once = 0  # slower to read: memory that several processes share is counted once, as on the judge
    for p in pids:
        with contextlib.suppress(OSError):
            for line in Path(f"/proc/{p}/smaps_rollup").read_text().splitlines():
                if line.startswith(("Pss:", "SwapPss:")):
                    shared_once += _kb(line.split(":")[1])
    return shared_once / 1024


def _mac_mb(pids: list[int]) -> float:
    libc, total = ctypes.CDLL(None), 0
    for p in pids:
        usage = (ctypes.c_uint64 * 64)()  # struct rusage_info_v0: a 16-byte id, then numbers
        if libc.proc_pid_rusage(p, 0, ctypes.byref(usage)) == 0:
            total += usage[9]             # ri_phys_footprint, what Activity Monitor calls memory
    return total / 2**20


def memory_mb(pid: int) -> float:
    pids = family(pid)
    return _linux_mb(pids) if sys.platform == "linux" else _mac_mb(pids)


def run(cmd, *, seconds=None, memory=False, **popen) -> tuple[subprocess.CompletedProcess, str | None]:
    """The finished command and why it was stopped: "time", "memory" or None. seconds: a hard stop."""
    can_look = memory and sys.platform in ("linux", "darwin")
    limit, start, stopped = memory_limit_mb(), time.monotonic(), None
    proc = subprocess.Popen(cmd, **popen)
    try:
        while True:
            try:
                out, err = proc.communicate(timeout=EVERY_S)
                return subprocess.CompletedProcess(cmd, proc.returncode, out, err), stopped
            except subprocess.TimeoutExpired:
                pass
            if stopped:
                continue
            if seconds and time.monotonic() - start > seconds:
                stopped = "time"
            elif can_look and memory_mb(proc.pid) > limit:
                stopped = "memory"
            if stopped:
                _kill(proc)
    finally:  # also when this is interrupted
        if proc.poll() is None:
            _kill(proc)
            proc.wait()


def _kill(proc):
    if os.name != "posix":
        return proc.kill()
    for pid in family(proc.pid):
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.kill(pid, signal.SIGKILL)
