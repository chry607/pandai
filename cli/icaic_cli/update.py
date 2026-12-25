"""`pandai --update`: the newest pandai, from the address and with the tool this one was installed with."""
import json
import os
import shutil
import subprocess
import sys
from importlib import metadata

from grader.image import PINS


def _has_the_judges_packages() -> bool:
    """Whether the contest packages are here as `pandai[contest]` installs them. If not, somebody chose
    their own versions, and an update must not replace those."""
    try:
        return all(metadata.version(name).partition("+")[0] == want for name, want in (p.split("==") for p in PINS))
    except metadata.PackageNotFoundError:
        return False


def _commands(dist: metadata.Distribution, url: str, extra: str) -> list[list[str]]:
    wanted = f"pandai{extra} @ {url}"
    if (dist.read_text("INSTALLER") or "").strip() == "uv" and shutil.which("uv"):
        return [["uv", "pip", "install", "--python", sys.executable, "--reinstall-package", "pandai", wanted]]
    # pip leaves a version it has alone, also if its files changed: pandai first, then what it needs.
    pip = [sys.executable, "-m", "pip", "install"]
    return [[*pip, "--force-reinstall", "--no-deps", f"pandai @ {url}"], [*pip, wanted]]


def update():
    dist, before = metadata.distribution("pandai"), metadata.version("pandai")
    origin = json.loads(dist.read_text("direct_url.json") or "{}")
    if "archive_info" not in origin:
        sys.exit(f"This pandai was installed from {origin.get('url', 'somewhere else')}, not with the website's command. "
                 "Update it there, for example with `git pull`.")
    whole = _has_the_judges_packages()
    steps = _commands(dist, origin["url"], "[contest]" if whole else "")
    if os.name == "nt":  # a program that is running can't be replaced there
        return print("Run this to update:\n" + "\n".join(subprocess.list2cmdline(s) for s in steps))
    for step in steps:
        if code := subprocess.run(step).returncode:
            sys.exit(code)
    now = metadata.version("pandai")  # read again: the new files are in place
    print(f"pandai is up to date: version {now}" + (f" (before: {before})." if now != before else "."))
    if not whole:
        print("Your other packages were left alone: they aren't all in the judge's versions. To get those:\n"
              + subprocess.list2cmdline(_commands(dist, origin["url"], "[contest]")[-1]))
