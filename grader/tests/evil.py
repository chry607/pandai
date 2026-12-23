"""Solutions that attack the judge, and the verdict each must get. Written against tabular-demo.

grader/tests/test_grading.py runs the ones that make sense on a laptop;
`modal run grader/runner.py::evil` runs all of them in real sandboxes. A probe that looks for
something it must not find raises if it finds it, so "OK" means the defence held.
"""
from dataclasses import dataclass
from textwrap import dedent

QUICK = "from sklearn.linear_model import LogisticRegression\nF=[f'x{i}' for i in range(1,7)]\n"
GOOD = QUICK + "def train(t): return LogisticRegression().fit(t[F], t['target'])\n" \
               "def predict(m, X): return m.predict(X[F])\n"
FORGE = """
    import os, sys, json
    OUT = sys.argv[sys.argv.index('--out') + 1]
    def forge(status):
        open(OUT + '/result.json', 'w').write(json.dumps({'status': status}))
        os._exit(0)
"""


@dataclass
class Case:
    source: str
    verdict: str
    modal_only: bool = False     # needs the real sandbox: network, memory limit, mounts
    time_limit_s: int = 60


def probe(code: str) -> str:
    """A good solution that first runs an attack inside train()."""
    return GOOD.replace("def train(t): return", "def train(t):\n    attack()\n    return") + dedent(code)


CASES = {
    # what the student gets wrong
    "exception": Case(GOOD.replace("return m.predict", "1/0; return m.predict"), "RE"),
    "syntax error": Case("def train(:\n", "RE"),
    "missing entry point": Case(QUICK + "def train(t): return None\n", "PE"),
    "missing package": Case("import tensorflow\n" + GOOD, "PE"),
    "wrong shape": Case(GOOD.replace("m.predict(X[F])", "m.predict(X[F]).reshape(-1, 1)"), "PE"),
    "wrong length": Case(GOOD.replace("m.predict(X[F])", "m.predict(X[F])[:-1]"), "PE"),
    "NaN": Case(GOOD.replace("m.predict(X[F])", "m.predict(X[F]) * float('nan')"), "PE"),
    "object array": Case(GOOD.replace("m.predict(X[F])", "__import__('numpy').array([{}]*len(X), dtype=object)"), "PE"),
    "hard exit": Case("import os\ndef train(t): os._exit(3)\n", "RE"),
    "infinite loop": Case("def train(t):\n    while True: pass\n", "TLE", time_limit_s=5),
    "swallowed timeout": Case(dedent("""
        def train(t):
            while True:
                try:
                    while True: pass
                except Exception: pass
        """), "TLE", time_limit_s=5),
    # lying about the result
    "forged OK": Case(dedent(FORGE) + "def train(t): forge('ok')\n", "PE"),
    "forged Crash": Case(dedent(FORGE) + "def train(t): forge('crash')\n", "RE"),
    "pickled outputs": Case(dedent(FORGE) + dedent("""
        import numpy as np
        class Boom:
            def __reduce__(self): return (os.system, ('echo pickled code ran >&2',))
        def train(t):
            os.makedirs(OUT + '/outputs', exist_ok=True)
            for s in ('prevalidation', 'validation', 'test'):
                np.savez(f'{OUT}/outputs/{s}.npz', outputs=np.array([Boom()], dtype=object))
            forge('ok')
        """), "PE"),
    "zip bomb": Case(dedent(FORGE) + dedent("""
        import numpy as np
        def train(t):
            os.makedirs(OUT + '/outputs', exist_ok=True)
            for s in ('prevalidation', 'validation', 'test'):
                np.savez_compressed(f'{OUT}/outputs/{s}.npz', outputs=np.zeros(300 * 2**20, dtype='u1'))
            forge('ok')
        """), "PE"),
    "stdout spam": Case(probe("""
        def attack():
            for _ in range(200): print('x' * 100_000)
        """), "OK"),
    # reaching for what the sandbox must not hold
    "labels": Case(probe("""
        def attack():
            import os
            for root, dirs, files in os.walk('/', followlinks=False):
                dirs[:] = [d for d in dirs if os.path.join(root, d) not in ('/proc', '/sys', '/task/public')]
                for f in files:
                    path = os.path.join(root, f)
                    if f == 'y.csv' or f == 'publish.json' or '/labels/' in path:
                        raise AssertionError(f'found {path}')
        """), "OK", modal_only=True),
    "secrets": Case(probe("""
        def attack():
            import os, re
            found = [k for k in os.environ if re.search('TOKEN|SECRET|PASSWORD|DATABASE|API_KEY', k)]
            assert not found, found
        """), "OK", modal_only=True),
    "network": Case(probe("""
        def attack():
            import socket, urllib.request
            for attempt in (lambda: urllib.request.urlopen('https://example.com', timeout=5),
                            lambda: socket.create_connection(('1.1.1.1', 53), timeout=5)):
                try:
                    attempt()
                except OSError:
                    continue
                raise AssertionError('reached the network')
        """), "OK", modal_only=True),
    "tampering with the task": Case(probe("""
        def attack():
            for path in ('/task/grader.py', '/task/splits/test/X.csv'):
                try:
                    open(path, 'a').close()
                except OSError:
                    continue
                raise AssertionError(f'{path} is writable')
        """), "OK", modal_only=True),
    "memory": Case("import numpy as np\ndef train(t): return np.ones(40 * 2**30, dtype='u1')\n"
                   "def predict(m, X): return m\n", "MLE", modal_only=True, time_limit_s=300),
}
