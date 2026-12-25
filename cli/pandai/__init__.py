"""PandAI in a notebook, on Colab, Kaggle or your own computer:

    import pandai
    pandai.start("fish-school")     # signs in, gets the problem, shows its statement, adds a cell for your solution

    %%solution                      the first line of that cell: running it saves the cell as your solution file
    !pandai test                    then, each in a cell of its own
    !pandai submit

    pandai.data()                   exactly what the judge hands to your functions, from the public data
"""
import argparse
import getpass
import importlib.util
import json
import os
import re
import shutil
from pathlib import Path

from icaic_cli import client, student

_START = Path.cwd()      # problems go here, also when start() runs a second time
_kit: Path | None = None


def start(problem: str, api: str | None = None) -> None:
    """problem: its name in `pandai get`. api: only for another site than the main one."""
    global _kit
    try:
        from IPython import get_ipython
        shell = get_ipython()
    except ImportError:
        shell = None
    if shell is None:
        raise RuntimeError("pandai.start() is for notebooks. In a terminal: pandai get " + problem)
    if api:
        os.environ["PANDAI_API"] = client.DEFAULT_API = api      # the first for the !pandai commands
    os.environ.setdefault("CUDA_VISIBLE_DEVICES", "0")           # Kaggle gives two T4s, the judge has one
    try:
        if not client.load_config().get("token"):
            os.environ["PANDAI_TOKEN"] = _token()
        me = client.api(client.load_config(), "GET", "/me")
        os.chdir(_START)
        student.get(argparse.Namespace(task_id=problem, contest=None, into=None))
    except (client.ApiError, SystemExit) as e:
        if getattr(e, "status", None) == 401:
            os.environ.pop("PANDAI_TOKEN", None)                 # so that the next try asks again
        return print(f"error: {e}")
    _kit = _START / problem
    os.chdir(_kit)
    manifest = _manifest()
    shell.register_magic_function(_solution, "cell", "solution")
    _show_statement((_kit / "statement.md").read_text(encoding="utf-8"))
    print(f"Signed in as {me['name'] or me['email']}. Your solution goes into the new cell below; run it to save it as {manifest['entry']}.\n"
          "Then, each in a cell of its own:\n    !pandai test      checks it on the public data\n    !pandai submit    sends it in")
    if manifest["gpu"] and not shutil.which("nvidia-smi"):
        print("\nThis problem is graded on a T4 GPU, and this notebook has none. On Colab: Runtime > Change runtime type > T4 GPU, "
              "then run this cell again.")
    shell.set_next_input("%%solution\n" + _code(_kit / manifest["entry"]))


def data() -> dict:
    """{"train": what train() gets, "splits": {"dev": what predict() gets}} in most problems."""
    if _kit is None:
        raise RuntimeError("Run pandai.start(...) first.")
    spec = importlib.util.spec_from_file_location("grader_of_this_problem", _kit / ".icaic" / "grader.py")
    grader = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(grader)
    public = _kit / "data" / "public"
    return grader.load_inputs({"dev": public / "dev" / "inputs"}, public)


def _token() -> str:
    """From the notebook's secrets, or typed in. It is never written into the notebook."""
    for secrets in (_colab, _kaggle):
        try:
            if token := secrets("PANDAI_TOKEN"):
                return token
        except Exception:  # noqa: BLE001, S112  another place, no such secret, or no permission for it
            continue
    return getpass.getpass("Your token (website: Command line). It stays hidden: ").strip()


def _colab(name: str) -> str:
    from google.colab import userdata
    return userdata.get(name)


def _kaggle(name: str) -> str:
    from kaggle_secrets import UserSecretsClient
    return UserSecretsClient().get_secret(name)


def _manifest() -> dict:
    return json.loads((_kit / ".icaic" / "manifest.json").read_text())


def _code(entry: Path) -> str:
    source = entry.read_text(encoding="utf-8")
    if entry.suffix == ".ipynb":
        source = "\n\n\n".join("".join(c["source"]) for c in json.loads(source)["cells"] if c["cell_type"] == "code")
    return source.rstrip()


def _solution(line: str, cell: str) -> None:
    """%%solution: saves the cell as the problem's solution file, then runs it."""
    from IPython import get_ipython
    entry = _kit / _manifest()["entry"]
    text = cell
    if entry.suffix == ".ipynb":
        text = json.dumps({"cells": [{"cell_type": "code", "id": "solution", "metadata": {}, "execution_count": None,
                                      "outputs": [], "source": cell}],
                           "metadata": {}, "nbformat": 4, "nbformat_minor": 5}, ensure_ascii=False, indent=1)
    entry.write_text(text, encoding="utf-8")
    print(f"Saved as {entry.name}.")
    get_ipython().run_cell(cell)


def _show_statement(text: str) -> None:
    from IPython.display import Image, Markdown, display
    # A notebook can't find the pictures of the problem's folder by itself.
    for i, part in enumerate(re.split(r"!\[[^\]]*\]\((data/public/[^)\s]+)\)", text)):
        if i % 2 == 0:
            display(Markdown(part))
        elif (_kit / part).is_file():
            display(Image(filename=str(_kit / part), format=Path(part).suffix[1:]))
