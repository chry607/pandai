# Authoring tasks on the platform

You know the ICAIC syllabus and how to design a fair task. This guide covers only the platform
side: which files a task needs, what runs where, and how to test and publish a task.

You work on your own computer with one command-line tool, `icaic`. You don't need the platform's
code or any Modal, cloud or database account: `icaic task publish` uploads your folder and the
platform does the rest. Worked examples (read-only, on GitHub): `tasks/tabular-demo/` (batch) and
`tasks/lost-in-the-fog/` (interactive, see section 7).

---

## 0. Setup (once)

Python 3.13 (the judge's version), then:

```bash
python -m venv icaic-env && source icaic-env/bin/activate      # Windows: icaic-env\Scripts\activate
pip install "icaic[contest] @ git+https://github.com/chry607/pandai"
icaic login            # paste the personal token the admin gives you; keep it private
```

`[contest]` installs the judge's exact package versions, so local scores match the judge's.

---

## 1. The workflow

```
reference + baseline ─► data + generator ─► grader.py ─► statement.md + starter
                                                                │
          publish ◄── blind solve ◄── icaic task test ◄─────────┘
```

```bash
icaic task new <task-id>          # a folder with a working example to replace
icaic task test <task-id>         # package check + baseline and reference on every split
icaic task publish <task-id>      # upload; graded again on the real judge; then public
```

You write everything in a single folder, `<task-id>/`. Nothing goes to the website until
publishing accepts the folder. Keep your data generator **outside** that folder (section 2).

---

## 2. The task folder

```
<task-id>/
  task.yaml        id, title, metric, direction (higher|lower), time_limit_s, size_limit_mb (≤10),
                   gpu (bool), test_visibility (hidden|after_submission|after_date),
                   entry: solution.py | solution.ipynb
  statement.md     shown on the website and in the kit
  starter/         solution.py or solution.ipynb, matching `entry`
  baseline.py      → Min_Score      reference.py → SC_Score   (.ipynb if entry is a notebook)
  grader.py        the judge (section 3)
  data/public/                                   training data → public, on Hugging Face
  data/public/dev/{inputs,labels}/               labelled dev split: what check.py scores locally
  data/private/{prevalidation,validation,test}/{inputs,labels}/   → Modal Volumes + private R2 only
```

**Where each part goes:**

| Part | Where it ends up | Who can read it |
|---|---|---|
| `statement.md`, the starter, `grader.py`, `task.yaml`, `data/public/` | the kit and the public Hugging Face repo `icaic-upd/icaic-<task-id>` | **anyone on the internet** |
| `data/private/*/inputs` | Modal Volume, mounted **read-only inside the student's sandbox** | the student's code, while it runs |
| `data/private/*/labels` | a separate Modal Volume and private R2, read only by `score()` outside the sandbox | nobody but the grader |
| a data generator, your notebooks | **nowhere**: keep them outside the task folder | you |

Two consequences you won't find in any ML textbook:

- **`grader.py` ships in the kit**, so students can read it. Nothing secret may live in it: no
  seeds, no label logic beyond the metric.
- **Hidden *inputs* are readable by the student's code at runtime.** That is fine when the inputs
  don't give away the labels, as with images to classify. It isn't fine when they do (see section 7).

---

## 3. `grader.py`: the contract

The platform calls four functions. The same file runs in `check.py` on the student's machine,
on Modal, and on the backup worker.

```python
def load_inputs(inputs_dirs: dict[str, Path], public_dir: Path):
    """Read the training data and every split's inputs. Labels are never passed here."""

def run(solution, inputs) -> dict[str, object]:
    """Call the student's module once (train once), return {split: outputs}."""

def validate(outputs) -> None:
    """Called per split. Raise to reject malformed output (→ PE)."""

def score(outputs, labels_dir: Path) -> float:
    """Called per split, outside the sandbox. The raw metric; the platform normalizes it."""
```

**What the platform does around these functions:**
- **One run for all splits.** `run` receives the prevalidation, validation and test inputs together, so training happens once.
- **The student-facing interface is yours to choose.** `solution.train()`/`predict()`, a `Predictor` class, an `Agent.act()`: whatever `run` calls. Repeat it exactly in the statement and the starter.
- **Verdicts:**
  - an exception in `validate`, or a missing entry point → **PE**;
  - any other exception → **RE**;
  - over the time limit → **TLE**;
  - over memory → **MLE**;
  - an infrastructure failure → **Crash**, retried automatically and not counted.
- **Outputs cross from the sandbox to the scorer as JSON or `.npz` only**, with no pickle. Return arrays, numbers, lists and dicts.
- **Notebook entries:** code cells run in order into one module, `%` and `!` lines are skipped, and top-level training counts toward the time limit.
- **Determinism:** the same solution must give the same verdict locally, on Modal and on the backup. Seed what you control, and don't use the clock or the machine in `score`.

---

## 4. Limits of the grading environment

| | |
|---|---|
| Hardware | **CPU tasks:** up to 4 physical cores and 32 GB. **GPU tasks:** a T4 (16 GB, **fp16, no bf16**) |
| Time | CPU 15 min, GPU 10 min. Size the data so the **reference takes ≤ 6 min on the T4** (GPU) or ≤ ~60 % of the limit (CPU) |
| Network | none. Pretrained weights, tokenizers and corpora must be **task data** (`data/public/`) or in the contest image |
| Packages | Python 3.13 and the contest package list (`env/requirements-contest.txt`, generated from `grader/image.py`) |
| Submission | ≤ 10 MB, `.py` / `.ipynb` plus small data files. Students can't upload large fine-tuned weights |

The no-network rule and the 10 MB cap shape the task types that need foundation models (syllabus §9, and transfer learning in §5):
- Ship the base model in `data/public/`, or ask for it to be added to the image.
- Design the task so the student's adaptation fits in 10 MB or is computed within the time limit.
- Check Hugging Face repo size limits for large public data.

---

## 5. Testing before you publish

```bash
icaic task test <task-id>                               # package check, baseline, reference
icaic task test <task-id> <task-id>/starter/solution.py # any other solution, e.g. the starter
```

This runs the judge's own harness on your machine. It is not a sandbox, but the verdicts and
scores are the ones the judge will give (with `[contest]` installed). If `icaic task test <task-id>`
ends with "Ready to publish", publishing will accept the same folder unless the judge's hardware
changes the outcome (time limits, GPU).

**Things that must hold**, because `publish_task` refuses otherwise or because they break the platform:
- [ ] **Reference > baseline on every split.** Publishing refuses if any SC ≤ Min.
- [ ] **The reference runs within the time budget in section 4**, timed through `icaic task test`, not in your notebook.
- [ ] **The starter fails cleanly** (RE or PE), and doesn't break the grader.
- [ ] **One tiny "evil" solution per verdict lives in `<task-id>/tests/`:** wrong shape → PE, NaN → PE, `while True` → TLE.
- [ ] **A solution that reads every file and environment variable it can reach finds no labels.**
- [ ] **The statement, `task.yaml` and `grader.py` agree** on the metric, direction, limits and interface.

Then do a **blind solve**: someone who has only the kit (`statement.md`, the starter,
`data/public`, `check.py`). It's the cheapest way to find ambiguities and leaks.

---

## 6. Publishing

```bash
icaic task publish <task-id>
```

The folder is zipped and uploaded to private storage, then published on the platform. The command
waits and prints the result: Min and SC per split and the student kit's address, or the reasons it
was refused (with tracebacks). If you close the terminal, `icaic task status <job-id>` picks it up again.

Steps, in order. Publishing stops at the first failure, and **nothing is public until step 4**:
1. **Package check:** schema, required files, `grader.py` defines the four functions, no file in
   `data/public` identical to a hidden file, no `make_*` / `gen_*` generator inside the folder.
2. **Version:** the sha256 of the package (any change makes a new version).
3. **Hidden inputs and labels** → Modal Volumes (`icaic-task-inputs`, `icaic-task-labels`), then the
   **baseline and reference are graded on Modal** like any submission → Min and SC per split, and the
   reference's time. Publishing refuses if either isn't OK or SC isn't better than Min on every split.
4. **Kit + `data/public`** → `icaic-upd/icaic-<task-id>` on Hugging Face (public).

**Scoring:** `Reference = Min + 0.9·(SC − Min)` sets 100 points, unless a submission beats it;
the baseline sets 0.

**After publishing:**
- **Check it as a student:** download the kit, run `check.py`, make one real submission.
- **Any change means a new version.** Don't change hidden data once students have submitted to a version, because their stored scores would no longer be comparable.

---

## 7. Interactive tasks (syllabus §6, "choosing actions in interactive environments")

An interactive task fits the same contract: `run` plays every episode and returns one result per
episode, and `score` turns the results into the metric. See `tasks/lost-in-the-fog/grader.py`: the
rules of the game live in `grader.py`, so `check.py`, `icaic task test` and Modal all play it the same
way. It grades correctly. What it doesn't do yet is keep the environment secret:

- **The hidden input is the answer.** A map file contains the goal and the optimal path. Under the
  batch contract the maps sit in the sandbox's input volume, where the agent can simply open them.
- **The environment runs during the episode.** With the environment and the agent in the same
  process, the agent can also reach the environment's state through `gc` or `inspect`.

Grading interactive tasks safely needs the environment in a **separate process that the
student's code can't read**, talking to the agent over a pipe, with episode logs scored
outside. That isn't in v1 of `PLAN.md` yet. Until it is:
- publish interactive tasks as **practice only, with public environments**;
- or cast the problem as batch: offline RL from logged trajectories, or a policy returned as an
  artefact (a table or weights) that `score` rolls out itself outside the sandbox.

**From the sample:** the original `sample_problems/rl/` is still in the public git history, hidden
maps and seed included. The task now uses new, private seeds. That only helps while generators stay
out of git (`tasks/generators/` is ignored for that reason).
