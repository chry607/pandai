# Authoring tasks on the platform

You know the ICAIC syllabus and how to design a fair task. This guide covers only the platform
side: which files a task needs, what runs where, and how to test and publish a task.

You work on your own computer with one command-line tool, `icaic`. You don't need the platform's
code or any Modal, cloud or database account: `icaic task publish` uploads your folder and the
platform does the rest. Worked examples (on GitHub, without their hidden data): `tasks/tabular-demo/`
(a CSV), `tasks/shapes-demo/` (images, a notebook, a GPU) and `tasks/lost-in-the-fog/` (interactive,
see section 7). What students do is in [`students.md`](students.md).

---

## 0. Setup (once)

Python 3.13 (the judge's version), then:

```bash
python -m venv icaic-env && source icaic-env/bin/activate      # Windows: icaic-env\Scripts\activate
pip install "icaic[contest] @ https://github.com/chry607/pandai/archive/refs/heads/main.tar.gz"
icaic login            # paste a token from the website: Command line. Keep it private
```

`[contest]` installs the judge's exact package versions, so local scores match the judge's.
`uv pip install` takes the same line. Install from this archive address, not `git+https://…`:
the repository uses SHA-256 commit ids, which uv's git support and older git versions can't fetch.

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
icaic task kit <task-id>          # what students will get, as a zip: for the blind solve
icaic task publish <task-id>      # upload; graded again on the real judge; students don't see it yet
icaic task open <task-id>         # only for a practice problem: let students practise on it
icaic task pull <task-id>         # later, on any computer: the published folder, to edit and republish
```

Publishing also works on the website: **Publish**, with the folder as a zip.

You write everything in a single folder, `<task-id>/`. Nothing goes to the website until
publishing accepts the folder. Publishing takes only the package files listed in section 2;
anything else in the folder stays on your computer. Still keep your data generator **outside**
the folder (section 2), so it can't end up in a package directory by mistake.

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
  data/public/dev/{inputs,labels}/               labelled dev split: what `icaic test` scores
  data/private/{prevalidation,validation,test}/{inputs,labels}/   → the judge's private storage
```

**Where each part goes:**

| Part | Where it ends up | Who can read it |
|---|---|---|
| `statement.md`, the starter, `grader.py`, `task.yaml`, `data/public/` | the kit, in the Hugging Face repo `icaic-upd/icaic-<task-id>` | setters, until the problem opens or its contest starts. Then **anyone on the internet** |
| `data/private/*/inputs` | a Modal Volume, mounted **read-only inside the student's sandbox**. For a problem open for practice, also a private download | the student's code while it runs. In practice also the student (see below) |
| `data/private/*/labels` | a separate Modal Volume, read only by `score()` outside the sandbox | nobody but the grader |
| `baseline.py`, `reference.py` and the zip you published | the labels' Volume | setters and admins (`icaic task pull`) |
| a data generator, your notebooks, `tests/`, anything not listed above | **nowhere**: never packed | you |

Three consequences you won't find in any ML textbook:

- **`grader.py` ships in the kit**, so students can read it. Nothing secret may live in it: no
  seeds, no label logic beyond the metric.
- **Hidden *inputs* are readable by the student's code at runtime.** That is fine when the inputs
  don't give away the labels, as with images to classify. It isn't fine when they do (see section 7).
- **Practice puts the hidden inputs on the student's computer.** `icaic evaluate` deletes them before
  the solution starts, but somebody who wants a copy can make one. So once a student has practised on a
  problem, no contest can use it. **Keep your fresh problems for contests** and open them afterwards.

**Pictures in the statement** go in `data/public/`, linked from the kit's folder: `![A map](data/public/map.png)`.
On the website they show once the problem is open.

**When students see test scores** (`test_visibility` in `task.yaml`; you always see them):

| Value | Test scores show |
|---|---|
| `after_date` | once a contest with this problem is final. Before that, practice leaves the test part out |
| `after_submission` | with every result. Use it for a problem that is only for practice |
| `hidden` | never |

---

## 3. `grader.py`: the contract

The platform calls four functions. The same file runs on the student's machine (`icaic test`,
`icaic evaluate`) and on Modal.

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
  - an infrastructure failure → **Crash**, retried by itself and not counted.
- **Outputs cross from the sandbox to the scorer as JSON or `.npz` only**, with no pickle. Return arrays, numbers, lists and dicts.
- **Notebook entries:** code cells run in order into one module, `%` and `!` lines are skipped, and top-level training counts toward the time limit.
- **Determinism:** the same solution must give the same verdict on your computer and on Modal. Seed what you control, and don't use the clock or the machine in `score`.

---

## 4. Limits of the grading environment

| | |
|---|---|
| Hardware | **CPU tasks:** up to 4 physical cores and 32 GB. **GPU tasks:** a T4 (16 GB, **fp16, no bf16**) |
| Time | CPU 15 min, GPU 10 min. Size the data so the **reference takes ≤ 6 min on the T4** (GPU) or ≤ ~60 % of the limit (CPU) |
| Network | none. Pretrained weights, tokenizers and corpora must be **task data** (`data/public/`) or in the contest image |
| Packages | Python 3.13 and the contest package list (`env/requirements-contest.txt`, generated from `grader/image.py`) |
| Submission | one `.py` or `.ipynb` file, ≤ 10 MB. Students can't upload fine-tuned weights |

The no-network rule and the 10 MB cap shape the task types that need foundation models (syllabus §9, and transfer learning in §5):
- Ship the base model in `data/public/`, or ask for it to be added to the image.
- Design the task so the student's adaptation is computed within the time limit.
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

Then do a **blind solve**: `icaic task kit <task-id>` writes `<task-id>-kit.zip`, exactly what a student
will have. Give it to somebody who hasn't seen the rest. It's the cheapest way to find ambiguities and
leaks. A setter can try a file on the real judge after publishing: **Problem bank** › the problem ›
**Try a file on the judge**.

---

## 6. Publishing

```bash
icaic task publish <task-id>
```

The command zips the package files for you (it prints what it left out), uploads the zip to private
storage, then publishes it on the platform. From inside the folder, `icaic task publish .` works too.
It waits and prints the result: Min and SC per split, or the reasons it was refused (with tracebacks).
If you close the terminal, `icaic task status <job-id>` picks it up again.

Steps, in order. Publishing stops at the first failure, and **nothing becomes public**:
1. **Package check:** schema, required files, `grader.py` defines the four functions, no file in
   `data/public` identical to a hidden file, no `make_*` / `gen_*` generator inside a package directory.
2. **Version:** the sha256 of the package (any change makes a new version).
3. **Hidden inputs and labels** → Modal Volumes (`icaic-task-inputs`, `icaic-task-labels`), then the
   **baseline and reference are graded on Modal** like any submission → Min and SC per split, and the
   reference's time. Publishing refuses if either isn't OK or SC isn't better than Min on every split.
4. **Kit + `data/public`** → `icaic-upd/icaic-<task-id>` on Hugging Face, still private. The uploaded zip
   is deleted; one copy stays with the labels, for `icaic task pull`.

**Scoring:** `Reference = Min + 0.9·(SC − Min)` sets 100 points, unless a submission beats it;
the baseline sets 0.

**After publishing** only problem setters see the problem. Decide what it is for:

- **A contest.** Tick it under **Set contests** (section 8). It opens by itself: its kit when the contest
  starts, and practice once the contest is final.
- **Practice.** `icaic task open <task-id>`, or **Open for practice** on its page in the **Problem bank**.
  Students see it at once. This can't be taken back.

**Changing it later.** `icaic task pull <task-id>` downloads the folder, and publishing it again makes a new
version. Contests that have started keep theirs. Don't change hidden data once students have submitted to a
version: their stored scores would no longer be comparable, and the practice leaderboard starts again with
each version. A new version of a problem in an upcoming contest is used only after you save that contest again.

---

## 7. Interactive tasks (syllabus §6, "choosing actions in interactive environments")

An interactive task fits the same contract: `run` plays every episode and returns one result per
episode, and `score` turns the results into the metric. See `tasks/lost-in-the-fog/grader.py`: the
rules of the game live in `grader.py`, so `icaic test`, `icaic task test` and Modal all play it the same
way. It grades correctly. What it can't do is keep the environment secret:

- **The hidden input is the answer.** A map file contains the goal and the optimal path. Under the
  batch contract the maps sit in the sandbox's input volume, where the agent can simply open them.
- **The environment runs during the episode.** With the environment and the agent in the same
  process, the agent can also reach the environment's state through `gc` or `inspect`.

Grading interactive tasks safely needs the environment in a **separate process that the
student's code can't read**, talking to the agent over a pipe, with episode logs scored
outside. The platform doesn't do that. So:
- set `interactive: true` in `task.yaml`. The task is then **for practice only, on the public
  environments** in `data/public/dev`: students score it with `icaic test`, the platform never hands out
  the hidden ones, and no contest can use it;
- or cast the problem as batch: offline RL from logged trajectories, or a policy returned as an
  artefact (a table or weights) that `score` rolls out itself outside the sandbox.

**From the sample:** the original `sample_problems/rl/` is still in the public git history, hidden
maps and seed included. The task now uses new, private seeds. That only helps while generators stay
out of git (`tasks/generators/` is ignored for that reason).

---

## 8. Mock contests

Website: **Set contests › New contest**. Set the title, a note for students, the start (Manila time), how
long it lasts, an optional leaderboard freeze (minutes before the end), how many submissions each problem
allows, the problems, ticked in the order they should appear (A, B, C…), and who competes: everyone alone, or
teams of three.

- **Which problems.** Only ones no student has practised on, and no interactive ones. The form leaves the
  others out.
- **Versions.** Each problem is pinned to its current version when you save. Republishing later doesn't
  change a contest that has started.
- **Hidden until the start.** Students can't practise or see the problems before. After the end they open
  for practice by themselves, unless another contest that hasn't ended uses them too.
- **What you can still change.** Before the start: everything. While it runs: the title, note, length,
  freeze and submission limits. Afterwards: the title and note. A contest nobody has submitted to can be
  deleted.
- **Submissions.** 10 for a CPU problem and 6 for a GPU problem to begin with, per person or per team. Every
  run costs judge time, on a GPU the most. Practice costs almost nothing.
- **Teams.** Exactly three people, set before the start. A team is one participant: its members share the
  submissions, the limit and the finals.
- **During the contest** the leaderboard uses validation scores. After the freeze students see it as it was
  then; you always see it live, and can switch to the students' view.
- **Questions.** Students ask on the contest's **Questions** tab. You answer there, to the one who asked or to
  everyone, and can announce something to everyone.
- **Finals.** Each participant picks up to two submissions per problem. Missing picks are filled with their
  best validation scores.
- **After the end**, once the last submissions are graded, the final ranking appears by itself. It uses the
  finals' **test** scores: 100 points per problem for the reference (90 % of the way from the baseline to your
  `reference.py`) or the best final, whichever is higher. Ties go to less time.
- **Disqualifying** somebody, on the contest's page, takes them out of the ranking and recomputes everyone's
  points. **Put back** undoes it.
- **Judging again.** If a result looks wrong, open the submission and press **Judge it again**. The ranking follows.
- **If the month's judge budget runs out**, new submissions wait as **Waiting** instead of failing, and start
  once the budget is raised or the month is over. The admin sees this under **Overview**.

Your contest page lists every submission (who, problem, verdict, scores, finals). Each problem's page in the
**Problem bank** lists all of its submissions, from practice and contests, and who has downloaded its hidden
inputs.

**Replays.** After a contest anybody can do it over on their own clock (**Start a replay** on its page). They
practise its problems, and see where those runs would have ranked. The official ranking stays as it is.
