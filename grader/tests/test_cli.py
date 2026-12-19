"""The coach's side: packing/unpacking a task package and the CLI's local commands."""
import stat
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

import pytest

from grader import image, taskpkg

ROOT = Path(__file__).resolve().parents[2]
TASK = ROOT / "tasks" / "tabular-demo"


def test_contest_extra_matches_image_pins():
    extra = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["optional-dependencies"]["contest"]
    assert extra == image.PINS


def test_pack_unpack_roundtrip(tmp_path):
    z = taskpkg.pack(TASK, tmp_path / "p.zip")
    out = taskpkg.unpack(z, tmp_path / "x")
    assert out.name == "tabular-demo"
    assert taskpkg.version(out) == taskpkg.version(TASK)
    assert taskpkg.check_package(out) == []


@pytest.mark.parametrize("name", ["../evil.py", "/etc/evil", "a/../../evil"])
def test_unpack_refuses_unsafe_paths(tmp_path, name):
    z = tmp_path / "p.zip"
    with zipfile.ZipFile(z, "w") as f:
        f.writestr("task.yaml", (TASK / "task.yaml").read_text())
        f.writestr(name, "x")
    with pytest.raises(ValueError, match="unsafe path"):
        taskpkg.unpack(z, tmp_path / "x")


def test_unpack_refuses_links(tmp_path):
    z = tmp_path / "p.zip"
    with zipfile.ZipFile(z, "w") as f:
        info = zipfile.ZipInfo("link")
        info.external_attr = (stat.S_IFLNK | 0o777) << 16
        f.writestr(info, "/etc/passwd")
    with pytest.raises(ValueError, match="links"):
        taskpkg.unpack(z, tmp_path / "x")


def cli(*args, cwd):
    return subprocess.run([sys.executable, "-m", "icaic_cli.main", *args], cwd=cwd, capture_output=True,
                          text=True, env={"PYTHONPATH": f"{ROOT}:{ROOT / 'cli'}", "PATH": "/usr/bin:/bin",
                                          "HOME": str(cwd)})


def test_new_then_test_reports_missing_data(tmp_path):
    r = cli("task", "new", "my-task", cwd=tmp_path)
    assert r.returncode == 0, r.stderr
    assert "id: my-task" in (tmp_path / "my-task" / "task.yaml").read_text()
    r = cli("task", "test", "my-task", cwd=tmp_path)
    assert r.returncode != 0 and "missing or empty data/private/test/labels/" in r.stdout


def test_task_test_passes_on_demo(tmp_path):
    r = cli("task", "test", str(TASK), cwd=tmp_path)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "Ready to publish" in r.stdout


def test_publish_needs_login(tmp_path):
    r = cli("task", "publish", str(TASK), cwd=tmp_path)
    assert r.returncode != 0 and "icaic login" in r.stderr
