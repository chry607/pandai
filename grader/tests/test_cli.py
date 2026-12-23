"""The coach's side: packing/unpacking a task package and the CLI's local commands."""
import stat
import subprocess
import sys
import tomllib
import zipfile
from pathlib import Path

import pytest

from grader import image, taskpkg
from grader.tests import TASK, needs_data

ROOT = Path(__file__).resolve().parents[2]


def test_contest_extra_matches_image_pins():
    extra = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["optional-dependencies"]["contest"]
    assert extra == image.PINS


@needs_data
def test_pack_unpack_roundtrip(tmp_path):
    z = taskpkg.pack(TASK, tmp_path / "p.zip")
    out = taskpkg.unpack(z, tmp_path / "x")
    assert out.name == "tabular-demo"
    assert taskpkg.version(out) == taskpkg.version(TASK)
    assert taskpkg.check_package(out) == []


@needs_data
def test_pack_takes_only_the_package(tmp_path):
    """Notes, tests, a generator and a venv beside the package stay on the coach's computer."""
    import shutil
    task = tmp_path / "tabular-demo"
    shutil.copytree(TASK, task)
    (task / "notes.ipynb").write_text("{}")
    (task / "make_data.py").write_text("SEED = 1")
    (task / "tests").mkdir()
    (task / "tests" / "evil_nan.py").write_text("x")
    (task / ".venv" / "lib").mkdir(parents=True)
    (task / ".venv" / "lib" / "big.so").write_bytes(b"0" * 100)
    (task / "data" / "raw").mkdir()
    (task / "data" / "raw" / "source.csv").write_text("a,b")

    assert taskpkg.check_package(task) == []  # the generator is left out, so it is no problem
    assert taskpkg.version(task) == taskpkg.version(TASK)
    assert taskpkg.left_out(task) == [".venv/", "make_data.py", "notes.ipynb", "tests/", "data/raw/"]
    with zipfile.ZipFile(taskpkg.pack(task, tmp_path / "p.zip")) as z:
        names = z.namelist()
    assert names == [p.relative_to(TASK).as_posix() for p in taskpkg.files(TASK)]


def test_generator_inside_the_package_is_refused(tmp_path):
    import shutil
    task = tmp_path / "tabular-demo"
    shutil.copytree(TASK, task)
    (task / "starter" / "gen_labels.py").write_text("SEED = 1")
    assert any("gen_labels.py" in p for p in taskpkg.check_package(task))


def test_unpack_accepts_one_top_folder(tmp_path):
    """A task folder zipped by Finder: everything under <folder>/, plus __MACOSX/."""
    z = tmp_path / "finder.zip"
    with zipfile.ZipFile(z, "w") as out:
        for p in taskpkg.files(TASK):
            out.write(p, "my-task/" + p.relative_to(TASK).as_posix())
        out.writestr("__MACOSX/my-task/._task.yaml", b"x")
    got = taskpkg.unpack(z, tmp_path / "x")
    assert got.name == "tabular-demo"
    assert taskpkg.version(got) == taskpkg.version(TASK)


def test_unpack_without_task_yaml_says_so(tmp_path):
    z = tmp_path / "bad.zip"
    with zipfile.ZipFile(z, "w") as out:
        out.writestr("readme.txt", "not a task")
    with pytest.raises(ValueError, match="no task.yaml"):
        taskpkg.unpack(z, tmp_path / "x")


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


@needs_data
def test_task_test_passes_on_demo(tmp_path):
    r = cli("task", "test", str(TASK), cwd=tmp_path)
    assert r.returncode == 0, r.stdout + r.stderr
    assert "Ready to publish" in r.stdout


@needs_data
def test_the_kit_for_a_blind_solve_works_and_holds_nothing_hidden(tmp_path):
    r = cli("task", "kit", str(TASK), cwd=tmp_path)
    assert r.returncode == 0, r.stdout + r.stderr
    with zipfile.ZipFile(tmp_path / "tabular-demo-kit.zip") as z:
        z.extractall(tmp_path)
    work = tmp_path / "tabular-demo"
    assert not [p for p in work.rglob("*") if p.name in ("private", "reference.py", "baseline.py")]
    (work / "solution.py").write_text((TASK / "baseline.py").read_text())
    r = cli("test", cwd=work)
    assert r.returncode == 0 and "verdict: OK" in r.stdout, r.stdout + r.stderr


@needs_data
def test_publish_needs_login(tmp_path):
    r = cli("task", "publish", str(TASK), cwd=tmp_path)
    assert r.returncode != 0 and "icaic login" in r.stderr
