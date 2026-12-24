from pathlib import Path

import pytest

TASKS = Path(__file__).resolve().parents[2] / "tasks"
TASK = TASKS / "tabular-demo"
needs_data = pytest.mark.skipif(not (TASK / "data").exists(), reason="the data of tasks/tabular-demo is not on GitHub")
