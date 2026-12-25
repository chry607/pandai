You know the ICAIC syllabus and how to design a fair problem. This guide covers only the platform: which files a problem needs, what runs where, how to test and publish it, and how to run a contest.

You work on your own computer with one command-line tool, `pandai`. You don't need the platform's code or any Modal, cloud or database account: `pandai task publish` uploads your folder and the platform does the rest. Worked examples, without their hidden data, are [on GitHub](https://github.com/chry607/pandai/tree/main/tasks): `tabular-demo` (a CSV), `shapes-demo` (images, a notebook, a GPU) and `lost-in-the-fog` ([interactive](#interactive-problems)). What students do is in [Using PandAI](/about/using).

## Set up your computer
Once, with Python 3.13 (the judge's version):

```bash
python3.13 -m venv pandai-env             # Windows: py -3.13 -m venv pandai-env
source pandai-env/bin/activate            # Windows: pandai-env\Scripts\activate
pip install "pandai[contest] @ https://github.com/chry607/pandai/archive/refs/heads/main.tar.gz"
pandai login
```

It asks for a token: make one under [Command line](/tokens) and keep it private. `[contest]` installs the judge's exact package versions, so local scores match the judge's. `uv pip install` takes the same line. Install from this archive address, not `git+https://…`: the repository uses SHA-256 commit ids, which uv's git support and older git versions can't fetch. `pandai --update` gets the newest version later.

## A problem from a table, without code
If your problem is a table (one row per example, one column with the answer), you need no code and no settings file. Save it from Excel as **CSV UTF-8**, then:

```bash
pandai create task
```

It asks seven short questions: the title, what the problem is about, where the table is, which column is the answer, how to score, a Python file or a notebook, and which columns students must not see. Press Enter to take what it suggests; without a table of your own it takes an example. Then it writes the whole folder, shares out the rows at random between students and the hidden tests, and checks everything. `READ ME FIRST.txt` in the folder says what each file is.

- **The table:** at least 100 rows with an answer, better a few hundred or more. The answer is a number, or one of up to 20 kinds with at least 20 rows each. Empty cells elsewhere are fine.
- **Rows that belong together** (ten measurements of one sample, say) can end up on both sides, which makes the problem too easy. Keep one row per sample.
- **The solutions** it writes already work: the starter guesses at random and earns 0 points, the baseline is the best answer without looking at the data, the reference sets the top. A better reference makes a better scale.
- **To upload:** `pandai task publish <problem>`. It checks everything on your computer first and uploads nothing if something is wrong.
- **Another table later:** `pandai task data <problem> <table.csv>`, with the same columns.

For pictures, sound, text files, or an environment to act in, read on.

## The way of a problem
Write the reference and the baseline, then the data and its generator, then `grader.py`, then the statement and the starter. Test it, let somebody solve it blind, publish it.

```bash
pandai task new <problem>          # a folder with a working example to replace
pandai task test <problem>         # package check + baseline and reference on every split
pandai task kit <problem>          # what students will get, as a zip: for the blind solve
pandai task publish <problem>      # checks, then uploads; graded again on the real judge; students don't see it yet
pandai task open <problem>         # only for a practice problem: let students practise on it
pandai task pull <problem>         # later, on any computer: the published folder, to edit and republish
pandai task delete <problem>       # take it away; `pandai task restore <problem>` brings it back within 30 days
```

Publishing also works on the website: [Publish](/setter/upload), with the folder as a zip. In the [problem bank](/setter) you can tick some or all problems, and make a contest with them, open them for practice, or delete them.

**The starter** should run and give valid answers, but earn 0 points on the hidden tests, so that students begin with something that works and nobody can hand it in as it is. `pandai task test` tells you if it doesn't.

**CPU or GPU** is the `gpu` line in `task.yaml`, and holds for everybody's submissions. A GPU costs more, so `pandai task test` and `pandai task publish` tell you when that line and your reference solution don't fit together. You decide.

Nothing goes to the website until publishing accepts the folder. It takes only the files listed in the next part; anything else in the folder stays on your computer. Still keep your data generator **outside** the folder, so it can't end up in a package directory by mistake.

## The problem's folder
```
<task-id>/
  task.yaml        id, title, metric, direction (higher|lower), time_limit_s, size_limit_mb (≤10),
                   gpu (bool), test_visibility (hidden|after_submission|after_date),
                   entry: solution.py | solution.ipynb,
                   interactive: true (only for an environment to act in, see below)
  statement.md     shown on the website and in the kit
  starter/         solution.py or solution.ipynb, matching `entry`: runs, but earns 0 points
  baseline.py      → Min_Score      reference.py → SC_Score   (.ipynb if entry is a notebook)
  grader.py        the judge (next part)
  data/public/                                   training data → public, on Hugging Face
  data/public/dev/{inputs,labels}/               labelled dev split: what `pandai test` scores
  data/private/{prevalidation,validation,test}/{inputs,labels}/   → the judge's private storage
```

**Where each part goes:**

| Part | Where it ends up | Who can read it |
|---|---|---|
| `statement.md`, the starter, `grader.py`, `task.yaml`, `data/public/` | the kit, in the Hugging Face repo `icaic-upd/icaic-<task-id>` | setters, until the problem opens or its contest starts. Then **anyone on the internet** |
| `data/private/*/inputs` | a Modal Volume, mounted **read-only inside the student's sandbox**. For a problem open for practice, also a private download | the student's code while it runs. In practice also the student (see below). Of an interactive problem: nobody but the grader |
| `data/private/*/labels` | a separate Modal Volume, read only by `score()` outside the sandbox | nobody but the grader |
| `baseline.py`, `reference.py` and the zip you published | the labels' Volume | setters and admins (`pandai task pull`) |
| a data generator, your notebooks, `tests/`, anything not listed above | **nowhere**: never packed | you |

Three consequences:

- **`grader.py` ships in the kit**, so students can read it. Nothing secret may live in it: no
  seeds, no label logic beyond the metric.
- **Hidden *inputs* are readable by the student's code at runtime.** That is fine when the inputs
  don't give away the labels, as with images to classify. When they do, make the problem
  [interactive](#interactive-problems).
- **Practice puts the hidden inputs on the student's computer.** `pandai submit` deletes them before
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

## grader.py, the judge
The platform calls four functions. The same file runs on the student's machine (`pandai test`,
`pandai submit` in practice) and on Modal.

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
- **Show, don't only tell.** A student who opens a problem should see at once what comes in and what goes out. The example `statement.md` has the places for it: the job in three steps, one real example with its right answer and why, a table of everything the functions get (type, shape, from where to where), and a sample of what to return. For pictures, sound or a game, save a picture or a GIF as `data/public/example.png` and write `![What it shows](data/public/example.png)`. Use only public data for examples. The picture appears on the website once students can see the problem; in your own preview before that it is missing.
- **Type hints.** Give `train` and `predict` in the starter the types they get and return, such as `def predict(model: Any, X: pd.DataFrame) -> np.ndarray:`.
- **Loading data is the grader's job.** `load_inputs` opens and decodes every file, and `run` hands the solution data that is ready to use: arrays, tables, pictures, never a path or the bytes of a file. Students write only the solution. Preparing the data further, such as scaling or features, belongs there.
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

## Limits
| | |
|---|---|
| Hardware | **CPU:** up to 4 physical cores and 32 GB. **GPU:** a T4 (16 GB, **fp16, no bf16**) |
| Time | CPU 15 min, GPU 10 min. Size the data so the **reference takes ≤ 6 min on the T4** (GPU) or ≤ ~60 % of the limit (CPU) |
| Network | none. Pretrained weights, tokenizers and corpora must be **data of the problem** (`data/public/`) |
| Packages | Python 3.13, its standard library and [ICAIC's official list](/docs). Nothing else can be imported, by a solution or by your `grader.py`, and `pandai task test` checks that too |
| Submission | one `.py` or `.ipynb` file, ≤ 10 MB. Students can't upload fine-tuned weights |
| Package | a zip up to 5 GB, 20 GB unpacked |

Any kind of file can be an input, so every kind of data in the syllabus works: [how to read each](/syllabus/contest#kinds-of-data).

The missing network and the 10 MB cap shape the problems that need a pretrained model (syllabus sections 5 and 9):

- Ship the base model in `data/public/`.
- Design the problem so that the student's adaptation is computed within the time limit.
- `score` runs without a GPU, so a language model can't be the judge.

## Test it before you publish
```bash
pandai task test <task-id>                               # package check, baseline, reference
pandai task test <task-id> <task-id>/starter/solution.py # any other solution, e.g. the starter
```

This runs the judge's own harness on your machine. It is not a sandbox, but the verdicts and
scores are the ones the judge will give (with `[contest]` installed). If `pandai task test <task-id>`
ends with "Ready to publish", publishing will accept the same folder unless the judge's hardware
changes the outcome (time limits, GPU).

**Things that must hold**, because publishing refuses otherwise or because they break the contest:
- **Reference > baseline on every split.** Publishing refuses if any SC ≤ Min.
- **The reference runs within the [time budget](#limits)**, timed through `pandai task test`, not in your notebook.
- **The starter runs and earns 0 points** on every hidden split (`pandai task test` notes it if not).
- **One tiny "evil" solution per verdict lives in `<task-id>/tests/`:** wrong shape → PE, NaN → PE, `while True` → TLE.
- **A solution that reads every file and environment variable it can reach finds no labels.**
- **The statement, `task.yaml` and `grader.py` agree** on the metric, direction, limits and interface.

Then do a **blind solve**: `pandai task kit <task-id>` writes `<task-id>-kit.zip`, exactly what a student
will have. Give it to somebody who hasn't seen the rest. It's the cheapest way to find ambiguities and
leaks. A setter can try a file on the real judge after publishing: **Problem bank** › the problem ›
**Try a file on the judge**.

## Publish it
```bash
pandai task publish <task-id>
```

The command zips the package files for you (it prints what it left out), uploads the zip to private
storage, then publishes it on the platform. From inside the folder, `pandai task publish .` works too.
It waits and prints the result: Min and SC per split, or the reasons it was refused (with tracebacks).
If you close the terminal, `pandai task status <job-id>` picks it up again.

Steps, in order. Publishing stops at the first failure, and **nothing becomes public**:
1. **Package check:** schema, required files, `grader.py` defines the four functions, no file in
   `data/public` identical to a hidden file, no `make_*` / `gen_*` generator inside a package directory.
2. **Version:** the sha256 of the package (any change makes a new version).
3. **Hidden inputs and labels** → Modal Volumes (`icaic-task-inputs`, `icaic-task-labels`), then the
   **baseline and reference are graded on Modal** like any submission → Min and SC per split, and the
   reference's time. Publishing refuses if either isn't OK or SC isn't better than Min on every split.
4. **Kit + `data/public`** → `icaic-upd/icaic-<task-id>` on Hugging Face, still private. The uploaded zip
   is deleted; one copy stays with the labels, for `pandai task pull`.

**Scoring:** `Reference = Min + 0.9·(SC − Min)` sets 100 points, unless a submission beats it;
the baseline sets 0.

**After publishing** only problem setters see the problem. Decide what it is for:

- **A contest.** Tick it under **Set contests** ([below](#contests)). It opens by itself: its kit when the contest
  starts, and practice once the contest is final.
- **Practice.** `pandai task open <task-id>`, or **Open for practice** on its page in the **Problem bank**.
  Students see it at once. This can't be taken back.

**Say what it is about.** On its page in the **Problem bank**, tick the syllabus topics and a difficulty. Students can then
filter by them, and the syllabus pages name the problem under **Practise it**. On the problem's page the topics stay
covered until somebody wants the hint. Changing them makes no new version.

**Changing it later.** `pandai task pull <task-id>` downloads the folder, and publishing it again makes a new
version. Contests that have started keep theirs. Don't change hidden data once students have submitted to a
version: their stored scores would no longer be comparable, and the practice leaderboard starts again with
each version. A new version of a problem in an upcoming contest is used only after you save that contest again.
On the website, **Upload a new version** on the problem's page takes only a package of that problem.

**Conflicts.** Before anything is published, PandAI looks at the package's id, title and statement. If the id is taken,
or another problem has the same title or statement, it says so and asks. `--yes` answers for a script.

**Deleting it.** **Delete the problem** on its page, or `pandai task delete <task-id>`. Students and new contests can't use it
any more. Past contests, submissions and scores stay, and so does the rule that a problem students have practised on can't be
in a contest, even if you publish it again under the same id. A problem in a contest that isn't over can't be deleted.
For 30 days it is listed under [Deleted problems](/setter/deleted), where you can restore it. After that it is gone for good.
If it was opened for practice or used in a contest, its results stay. Its stored files, such as the kit on Hugging Face, stay too.

## Interactive problems
For "choosing actions in interactive environments" (syllabus sections 6 and 11). The hidden data, such as a map or the environment's state, would be the answer. With `interactive: true` in `task.yaml` the judge keeps it away from the solution:

- `grader.py` and the hidden inputs stay in the judge's process. The solution runs in a **process of its own**, as a user who can read neither that process nor its files.
- `run` calls the solution as usual: `agent = solution.Agent()`, then `agent.act(observation)`. Each call goes over a pipe and back.

It is the same four functions, and `grader.py` holds the rules of the game, so `pandai test`, `pandai task test` and the judge all play it the same way. `tasks/lost-in-the-fog/grader.py` is a complete example. What to know when you write one:

- **What `run` hands to the solution, the solution has.** Pass observations, never the environment or an object that leads to it.
- Arguments and results are copied: numbers, strings, lists, dicts, arrays. An object of the solution's own, such as an agent, stays on its side. You can call it, read its attributes and pass it back; you can't index it or loop over it.
- An error in the solution arrives as an exception. With `except Exception` around each episode one failure costs that episode only. Running out of time or memory ends the whole run.
- Each call costs a little (about 0.05 ms on Linux). For long games let the solution act for many episodes in one call.
- Seeds of the environment belong into the hidden inputs, not into `grader.py`, which students can read.

**In practice** nobody gets the hidden environments. `pandai submit` plays the public ones in `data/public/dev` and sends the file with the score the student's computer worked out. The website says so and doesn't rank it. **In a contest** the hidden ones decide, like in any other problem, as long as no student has practised on it before.

If a solution can be judged without watching it act, a normal problem is simpler: offline learning from logged episodes, or a policy returned as a table that `score` plays out itself.

## Contests
**[Set contests](/setter/contests) › New contest.** Set the title, a note for students, the start (Manila time), how long it lasts, an optional leaderboard freeze, how many submissions each problem allows, the problems, ticked in the order they should appear (A, B, C…), who competes (everyone alone, or teams of three), and whether the result counts for ratings.

- **Which problems.** Only ones no student has practised on. The form leaves the others out.
- **Versions.** Each problem is pinned to its current version when you save. Republishing later doesn't change a contest that has started.
- **Hidden until the start.** Students can't practise or see the problems before. After the end they open for practice by themselves, unless another contest that hasn't ended uses them too.
- **What you can still change.** Before the start: everything. While it runs: the title, note, length, freeze and submission limits. Afterwards: the title and note. A contest nobody has submitted to can be deleted.
- **Submissions.** 10 for a CPU problem and 6 for a GPU problem to begin with, per person or per team. Every run costs judge time, on a GPU the most. Practice costs almost nothing and has no limit. A [virtual mock](/contests) of a finished contest keeps its limits.
- **Teams.** Exactly three people, set before the start. A team is one participant: its members share the submissions, the limit and the finals.
- **During the contest** each problem has its own leaderboard, with the raw validation scores. There is no overall one for now. After the freeze students see it as it was then; you always see it live, and can switch to the students' view.
- **Announcements and questions.** Students ask on the contest's **Questions** tab. You answer there, to the one who asked or to everyone. An announcement pops up on every participant's screen, whatever page they are on.
- **Finals.** Each participant picks up to two submissions per problem. Missing picks are filled with their best validation scores.
- **After the end**, once the last submissions are graded, the leaderboards show the finals' **test** scores by themselves. For the ratings, scores become points: 100 points per problem for the reference (90 % of the way from the baseline to your `reference.py`) or the best final, whichever is higher. Ties go to less time.
- **Judging again.** If a result looks wrong, open the submission and press **Judge it again**. The ranking and the ratings follow.
- **If the month's judge budget runs out**, new submissions wait as **Waiting** instead of failing, and start once the budget is raised or the month is over. The admin sees this under **Overview**.

The contest's **Submissions** tab shows everybody's, one problem at a time. Your contest page lists every submission (who, problem, verdict, scores, finals), with real names and downloads. Each problem's page in the **Problem bank** lists all of its submissions, from practice and contests, and who has downloaded its hidden inputs.

### Who counts
| | On the leaderboard | Changes others' places and points | Rating |
|---|---|---|---|
| Official | a place | yes | yes, if the contest is rated |
| Out of competition (`*`) | the place it would have had, in brackets | no | no |
| Disqualified | hidden, and can't submit any more | no | no |
| A virtual mock (`#`) | only its owner sees it | no | no |

Students are official unless they choose otherwise before their first submission. You and other setters are always out of competition, so you can try a contest without spoiling it. On the contest's page you can move a student out of competition and back, disqualify somebody, and put them back. Places, points and ratings are worked out again each time.

**Ratings** come from the final ranking of individual contests with Codeforces' formula, starting at 1500. Switch them off for a contest that is only a warm-up.

## Teaching with it
- **[Study plans](/plans):** problems in the order you want them done, with a due date if you like. Everybody sees their own progress, and you see everyone's.
- **News** in the [forum](/forum) goes to everybody's notifications. **Editorials** belong to a problem and show on its page. Only problem setters can post either, pin a thread or close it.
- The forum is read-only for students while a contest runs.
- A thread about a problem that students can't see yet is hidden from them until it opens.
