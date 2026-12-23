"""Every limit in one place (PLAN.md §13). The two caps per contest problem live on the contest."""
import os

MAX_PRACTICE = 30                      # scored practice runs per person and problem version
MAX_RUNNING = 2                        # submissions being graded at once, per person
MAX_NEW_PER_10_MIN = 20                # uploads one person may start
MAX_PREDICTIONS_BYTES = 50 * 2**20     # a practice upload; also in grader/runner.py

# Modal's workspace budget ($30) is the hard stop. Mock grading pauses a little before it, so
# submissions wait instead of crashing. Raise both together.
BUDGET_GUARD_USD = float(os.environ.get("MODAL_BUDGET_GUARD", "29"))
# What an hour of a sandbox costs at most (true: with a T4), and the time it needs to start.
USD_PER_HOUR = {True: 1.05, False: 0.45}
STARTUP_S = 60


def run_cost(spec: dict, seconds: float) -> float:
    return (seconds + STARTUP_S) / 3600 * USD_PER_HOUR[bool(spec.get("gpu"))]
