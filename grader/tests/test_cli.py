"""The coach's side: packing/unpacking a task package and the CLI's local commands."""
import json
import random
import re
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


def test_students_install_the_judges_packages():
    extra = tomllib.loads((ROOT / "pyproject.toml").read_text())["project"]["optional-dependencies"]["contest"]
    exported = (ROOT / "env" / "requirements-contest.txt").read_text()  # python -m grader.image --export
    assert extra == image.PINS == [line for line in exported.splitlines() if "==" in line]
    page = (ROOT / "web" / "content" / "guides" / "packages.md").read_text()  # the website's list
    assert image.PINS == [f"{name}=={version}" for name, version in re.findall(r"^\| \[(.+?)\].*?\| (.+?) \|", page, re.M)]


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


def cli(*args, cwd, typed=""):
    return subprocess.run([sys.executable, "-m", "icaic_cli.main", *args], cwd=cwd, capture_output=True, input=typed,
                          text=True, env={"PYTHONPATH": f"{ROOT}:{ROOT / 'cli'}", "PATH": "/usr/bin:/bin",
                                          "HOME": str(cwd)})


def test_new_then_test_reports_missing_data(tmp_path):
    r = cli("task", "new", "my-task", cwd=tmp_path)
    assert r.returncode == 0, r.stderr
    assert "id: my-task" in (tmp_path / "my-task" / "task.yaml").read_text()
    r = cli("task", "test", "my-task", cwd=tmp_path)
    assert r.returncode != 0 and "missing or empty data/private/test/labels/" in r.stdout


def test_create_makes_a_finished_problem_from_the_example(tmp_path):
    r = cli("create", "task", cwd=tmp_path, typed="Réactor: yield!\n" + "\n" * 6)
    assert r.returncode == 0 and "Your problem is ready" in r.stdout, r.stdout + r.stderr
    folder = tmp_path / "reactor-yield"
    assert "catalyst" in (folder / "statement.md").read_text() and "yield_percent" not in (folder / "data/private/test/inputs/X.csv").read_text()
    assert "Note: the starter" not in r.stdout                       # it runs, and earns nothing
    assert "def train(train: pd.DataFrame) -> Any:" in (folder / "starter/solution.py").read_text()
    assert "guess.uniform(" in (folder / "starter/solution.py").read_text()
    r = cli("create", "task", "Reactor yield", cwd=tmp_path)
    assert r.returncode != 0                                         # the folder is never written over


def test_create_takes_a_messy_table_and_a_new_one_later(tmp_path):
    rng = random.Random(1)
    rows = [(i, rng.uniform(0, 14), rng.choice(["Señorita", "Bukid", ""]), rng.random()) for i in range(400)]
    text = ["No;pH;Farm, name;noise;safe?"] + [f"{i};{p:.2f};{f};{n:.3f};{'yes' if 5 < p < 9 else 'no'}" for i, p, f, n in rows]
    text += [text[1], "999;7.0;Bukid;0.5;"]                          # a copy, and a row without an answer
    (tmp_path / "my water.csv").write_bytes("\n".join(text).encode("cp1252"))
    # A wrong place, an Excel file, then the table; a wrong column (text with many values is none), then the last; worst kind; notebook; hide No.
    typed = "Safe water\nWhich wells are safe?\nnowhere.csv\nbook.xlsx\n'my water.csv'\nblue\nnoise?\n5\n9\n3\n2\nsafe?\n1\n"
    r = cli("task", "create", cwd=tmp_path, typed=typed)
    assert r.returncode == 0 and "Your problem is ready" in r.stdout, r.stdout + r.stderr
    assert "Note:" not in r.stdout                                   # guesses among the kinds earn nothing either
    for said in ("There is no file nowhere.csv", "Save the table as CSV", "Type the column's name", "2 rows are left out", "Type a number from 1 to 3", "Not possible: safe?"):
        assert said in r.stdout, said
    folder = tmp_path / "safe-water"
    assert (folder / "starter/solution.ipynb").exists() and "No," not in (folder / "data/public/train.csv").read_text()
    assert "Señorita" in (folder / "statement.md").read_text()


    def example():
        """The rows with answers that the statement shows are always training rows: anything else gives hidden answers away."""
        shown = (folder / "statement.md").read_text().split("## An example")[1].split("\n## ")[0]
        rows = [[c.strip() for c in line.strip("|").split("|")] for line in shown.splitlines() if line.startswith("| ")][1:]
        train = [",".join(line.split(",")) for line in (folder / "data/public/train.csv").read_text().splitlines()[1:]]
        assert len(rows) == 3 and all(",".join(r) in train for r in rows), (rows, train[:3])
        return rows
    old = example()
    before = (folder / "data/private/test/labels/y.csv").read_text()
    (tmp_path / "new.csv").write_text("\n".join(text[:300]).replace("ñ", "n"))
    r = cli("task", "data", "safe-water", "new.csv", cwd=tmp_path)
    assert r.returncode == 0 and "Note:" not in r.stdout and before != (folder / "data/private/test/labels/y.csv").read_text(), r.stdout + r.stderr
    assert example() != old
    (tmp_path / "bad.csv").write_text("pH;noise\n1;2\n")
    r = cli("task", "data", "safe-water", "bad.csv", cwd=tmp_path)
    assert r.returncode != 0 and "no column Farm, name, safe?" in r.stderr


def test_task_yaml_mistakes_are_told_in_plain_words(tmp_path):
    cli("task", "new", "my-task", cwd=tmp_path)
    y = tmp_path / "my-task" / "task.yaml"
    good = y.read_text()
    y.write_text(good.replace("direction: higher", "direction: up"))
    assert "task.yaml, direction: Input should be 'higher' or 'lower'" in cli("task", "test", "my-task", cwd=tmp_path).stdout
    y.write_text(good.replace("TODO title", "Water: safe"))
    assert "task.yaml can't be read, line 2" in cli("task", "test", "my-task", cwd=tmp_path).stdout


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


ARCHIVE = "https://example.invalid/dev.tar.gz"


@pytest.fixture
def installed(monkeypatch):
    """pandai as somebody installed it; returns the commands an update runs."""
    from types import SimpleNamespace

    monkeypatch.syspath_prepend(ROOT / "cli")
    from icaic_cli import update

    def make(tool, *, origin=None, versions=None):
        files = {"INSTALLER": tool + "\n", "direct_url.json": json.dumps(origin or {"url": ARCHIVE, "archive_info": {}})}
        have = dict(pin.split("==") for pin in image.PINS) | {"pandai": "0.3.0"} | (versions or {})
        ran = []
        monkeypatch.setattr(update.metadata, "distribution", lambda _: SimpleNamespace(read_text=files.get))
        monkeypatch.setattr(update.metadata, "version", have.get)
        monkeypatch.setattr(update.shutil, "which", lambda name: "/bin/" + name)
        monkeypatch.setattr(update.subprocess, "run", lambda cmd: ran.append(cmd) or SimpleNamespace(returncode=0))
        return ran, update
    return make


def test_update_brings_pandai_and_the_judges_packages(installed):
    ran, update = installed("uv", versions={"torch": image.PINS[0].split("==")[1] + "+cu130"})  # PyTorch's own index
    update.update()
    assert ran == [["uv", "pip", "install", "--python", sys.executable, "--reinstall-package", "pandai",
                    f"pandai[contest] @ {ARCHIVE}"]]
    ran, _ = installed("pip")
    update.update()
    pip = [sys.executable, "-m", "pip", "install"]
    assert ran == [[*pip, "--force-reinstall", "--no-deps", f"pandai @ {ARCHIVE}"], [*pip, f"pandai[contest] @ {ARCHIVE}"]]


def test_update_leaves_versions_somebody_chose_alone(installed, capsys):
    ran, update = installed("uv", versions={"torch": "2.10.0"})
    update.update()
    assert ran[0][-1] == f"pandai @ {ARCHIVE}" and len(ran) == 1
    assert f'"pandai[contest] @ {ARCHIVE}"' in capsys.readouterr().out                 # how to get the judge's


def test_the_version_is_told(tmp_path):
    from importlib import metadata
    assert cli("--version", cwd=tmp_path).stdout == f"pandai {metadata.version('pandai')}\n"


def test_update_runs_nothing_where_it_can_not(installed, monkeypatch, capsys):
    ran, update = installed("uv", origin={"url": "file:///work/pandai", "dir_info": {"editable": True}})
    with pytest.raises(SystemExit, match="git pull"):
        update.update()
    installed("pip")
    monkeypatch.setattr(update.os, "name", "nt")                                      # pandai.exe is in use there
    update.update()
    assert ran == [] and "--force-reinstall" in capsys.readouterr().out


@needs_data
def test_publish_needs_login(tmp_path):
    r = cli("task", "publish", str(TASK), cwd=tmp_path)
    assert r.returncode != 0 and "pandai login" in r.stderr


def test_a_problem_that_fails_the_checks_is_not_uploaded(tmp_path, monkeypatch, capsys):
    from icaic_cli import coach, main

    cli("create", "task", "Yield", cwd=tmp_path, typed="\n" * 6)
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(coach, "load_config", dict)
    asked = []

    def api(cfg, method, path, body=None):
        asked.append(path)
        if path != "/me":
            raise coach.ApiError("the upload begins")
        return {}
    monkeypatch.setattr(coach, "api", api)
    monkeypatch.setattr(sys, "argv", ["pandai", "task", "publish", "yield"])
    with pytest.raises(SystemExit, match="the upload begins"):       # a good one gets there
        main.main()
    assert asked == ["/me", "/admin/tasks/uploads"]

    settings, code = tmp_path / "yield" / "task.yaml", (tmp_path / "yield" / "reference.py").read_text()
    for gpu, solution, said in (("false", code + "\n# device cuda", "will run every solution on a CPU"),
                                ("true", code, "doesn't seem to use a GPU")):
        settings.write_text(re.sub("gpu: .*", f"gpu: {gpu}", settings.read_text()))
        (tmp_path / "yield" / "reference.py").write_text(solution)
        with pytest.raises(SystemExit, match=said):                  # asked first, and nobody is there to answer
            main.main()
    settings.write_text(settings.read_text().replace("gpu: true", "gpu: false"))
    assert asked[2:] == ["/me", "/me"]
    del asked[2:]

    (tmp_path / "yield" / "reference.py").write_text((tmp_path / "yield" / "baseline.py").read_text())
    with pytest.raises(SystemExit, match="Nothing was uploaded"):
        main.main()
    assert asked[2:] == ["/me"] and "is not better than the baseline" in capsys.readouterr().out
