"""Interactive problems: the solution runs in a process of its own (harness.py --interactive), and the
grader uses it as if it were in the same one."""
import json
import textwrap

import pytest

from grader import local, verdicts
from grader.sandbox import outputs_io

GRADER = '''
import json
from dataclasses import dataclass
from pathlib import Path
import numpy as np

@dataclass
class Hint:
    low: int
    high: int

def load_inputs(inputs_dirs, public_dir):
    return {s: json.loads((Path(d) / "secret.json").read_text()) for s, d in inputs_dirs.items()}

def run(solution, inputs):
%s

def validate(outputs): pass
def score(outputs, labels_dir): return 0.0
'''
GUESS = '''
    out = {}
    for split, secrets in inputs.items():
        out[split] = []
        for secret in secrets:
            player, hint, tries = solution.Player(), Hint(0, 1000), 0
            while (guess := player.guess(hint)) != secret:
                tries += 1
                hint = Hint(guess + 1, hint.high) if guess < secret else Hint(hint.low, guess - 1)
            out[split].append(tries)
    return out
'''
BISECT = '''
class Player:
    def guess(self, hint):
        return (hint.low + hint.high) // 2
'''


@pytest.fixture
def play(tmp_path):
    """Runs a solution against a grader whose run() has this body. Returns (result.json, its outputs)."""
    def go(run_body, solution, *, name="solution.py", interactive=True, time_limit=20, secrets=(712, 3)):
        (tmp_path / "grader.py").write_text(GRADER % textwrap.indent(textwrap.dedent(run_body), "    "))
        entry = tmp_path / "sub" / name
        entry.parent.mkdir(exist_ok=True)
        entry.write_text(textwrap.dedent(solution))
        hidden = tmp_path / "hidden"
        hidden.mkdir(exist_ok=True)
        (hidden / "secret.json").write_text(json.dumps(secrets))
        out = tmp_path / "out"
        run = local.run_harness(tmp_path / "grader.py", entry, tmp_path, {"dev": hidden}, out, time_limit=time_limit,
                                interactive=interactive, delete_inputs=True)
        verdict, result = verdicts.classify(run)
        found = outputs_io.find("dev", out / "outputs") if verdict == "OK" else None
        return result | {"verdict": verdict}, found and outputs_io.load(found)
    return go


def test_the_grader_needs_no_change(play):
    """The same grader and solution, in one process and in two. The grader's own classes can be arguments."""
    results = [play(GUESS, BISECT, interactive=mode) for mode in (False, True)]
    assert [r["verdict"] for r, _ in results] == ["OK", "OK"], results
    assert results[0][1] == results[1][1] == [8, 9]


def test_values_arrive_as_they_were(play):
    result, out = play('''
        v = solution.answer()
        assert v[0] == (1, "a", None, True, 2.5) and type(v[0]) is tuple
        assert v[1] == {(0, 1): [1, 2], "s": {3}} and type(v[1]["s"]) is set
        assert v[2].dtype == np.float32 and v[2].tolist() == [[0, 1, 2], [3, 4, 5]]
        v[2][0, 0] = 9                                     # writable, like any array
        assert v[3] == 7 and v[3].dtype == np.int8
        assert np.isnan(v[4]) and v[5].tolist() == ["up", "down"]
        assert solution.SIZE == 64 and not hasattr(solution, "missing")
        model = solution.train(np.arange(4), scale=2)      # an object of the student's stays there ...
        assert repr(model) == "<Model in the solution>" and model.scale == 2
        assert solution.predict(model, [1, 2]) == [3, 5]   # ... and can be passed back
        return {"dev": solution.predict({"nested": [model]}["nested"][0], [0])}
        ''', '''
        import numpy as np
        SIZE = 64
        class Model:
            def __init__(self, scale): self.scale = scale
        def answer():
            return [(1, "a", None, True, 2.5), {(0, 1): [1, 2], "s": {3}}, np.arange(6, dtype="f4").reshape(2, 3),
                    np.int8(7), float("nan"), np.array(["up", "down"])]
        def train(data, scale):
            assert data.sum() == 6
            return Model(scale)
        def predict(model, xs):
            assert type(model) is Model
            print("a print does not get between the answers")
            return [model.scale * x + 1 for x in xs]
        ''')
    assert result["verdict"] == "OK", result
    assert out == [1]


def test_objects_the_grader_drops_are_freed(play):
    result, out = play('''
        for _ in range(50):
            solution.Agent().act()
        return {"dev": solution.alive()}
        ''', '''
        import weakref
        AGENTS = weakref.WeakSet()
        class Agent:
            def __init__(self): AGENTS.add(self)
            def act(self): return 1
        def alive(): return len(AGENTS)
        ''')
    assert result["verdict"] == "OK" and out <= 1, (result, out)


@pytest.mark.parametrize("interactive", [False, True])
@pytest.mark.parametrize("solution, verdict, error, traceback", [
    ("class Agent: pass", "PE", "missing entry point: Player", "solution.Player"),
    ("import tensorflow", "PE", "import failed: No module named 'tensorflow'", "import tensorflow"),
    ("import pytest", "PE", "(it is installed here, but it isn't a contest package)", "import pytest"),
    ("def Player(:", "RE", "SyntaxError", "def Player(:"),
    ("class Player:\n  def guess(self, hint): import tensorflow", "PE", "import failed: No module named 'tensorflow'", "in guess"),
    ("class Player:\n  def guess(self, hint): return hint.middle", "RE", "AttributeError: 'Hint' object has no attribute 'middle'", "in guess"),
    ("class Player:\n  def guess(self, hint): raise SystemExit('bye')", "RE", "SystemExit: bye", "in guess"),
    ("class Player:\n  def guess(self, hint):\n    while True: pass", "TLE", "time limit exceeded", None),
])
def test_errors_read_the_same(play, solution, verdict, error, traceback, interactive):
    result, _ = play(GUESS, solution, interactive=interactive, time_limit=2 if verdict == "TLE" else 20)
    assert result["verdict"] == verdict and error in result["error"], result
    assert traceback is None or traceback in result["traceback"]


def test_a_grader_can_forgive_an_episode_but_not_the_end_of_the_process(play):
    forgiving = '''
        out = []
        for i in range(3):
            try:
                out.append(solution.act(i))
            except Exception as exc:
                out.append(f"{type(exc).__name__}: {exc}")
        return {"dev": out}
        '''
    result, out = play(forgiving, "def act(i): return 1 // (i - 1)")
    assert out == [-1, "ZeroDivisionError: integer division or modulo by zero", 1], result
    result, _ = play(forgiving, "import os\ndef act(i): os._exit(3)")
    assert result["verdict"] == "RE" and "ended by itself (exit code 3)" in result["error"]


def test_the_solution_cannot_run_code_in_the_graders_process(play):
    """What comes back is never unpickled, and an answer that isn't one ends the run."""
    result, out = play('return {"dev": repr(solution.act())}', '''
        import os
        class Boom:
            def __reduce__(self): return os._exit, (3,)
        def act(): return Boom()
        ''')
    assert result["verdict"] == "OK" and out == "<Boom in the solution>", result
    result, _ = play('return {"dev": solution.act()}', '''
        import os
        def act():
            for fd in range(3, 30):
                try: os.write(fd, (12).to_bytes(8, "big") + b"not an answer")
                except OSError: pass
            return 1
        ''')
    assert result["verdict"] == "RE" and "can't be read" in result["error"], result


def test_a_notebook_can_play_too(play):
    cells = [{"cell_type": "code", "source": ["%matplotlib inline\n", *BISECT.splitlines(True)]}]
    result, out = play(GUESS, json.dumps({"cells": cells}), name="solution.ipynb")
    assert out == [8, 9] and result["skipped"] == ["cell 1 line 1: %matplotlib inline"], result
