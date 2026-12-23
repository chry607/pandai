# ICAIC Training Platform (UPD): Build Plan

## 1. Context
ICAIC has no practice platform like Codeforces. UP Diliman's ICAIC group (10–20 students and a coach) needs a website that reproduces the real contest:
- Coach-written tasks; students submit `solution.py` or `solution.ipynb` (CNN-style tasks), as the task requires.
- Grading on a T4 with no network and a wall-clock limit.
- Prevalidation, validation and test results, with the contest verdicts (OK/RE/TLE/MLE/PE/Crash).
- A limit on submissions per task (30 in the contest, lower by default in mocks), picking 2 final submissions, the leaderboard freeze, baseline→SC normalization.
- Practice mode (run locally, scored on the server) and timed mock contests graded on Modal (individual and team).

One developer (me), 1–2 months. **Goal:** the team practices on contest-identical grading every week, and the coach can publish a task in under an hour.

**Non-goals (v1):** hosted dev boxes, git-based submission, ratings, plagiarism detection, a public sign-up page, ClearML or W&B integration.

## 2. Decisions and costs

| Piece | Choice | Cost to me |
|---|---|---|
| Website | Next.js (App Router) on Vercel. It reads the database itself, so pages work while the API sleeps | Free tier |
| API (control plane) | FastAPI on **Render** (free web service), **outside Modal** so it stays up when the credits run out | Free: 750 instance hours a month, **shared by the production and the dev API**. It sleeps after 15 min; opening the website wakes it (about a minute) |
| Database + job queue | Neon Postgres | Free tier |
| File storage | **Cloudflare R2**: contest submissions, practice outputs, and the hidden **inputs** students download for practice | Free to 10 GB, then ≈ $0.015/GB-month |
| Grading, mocks | Modal Sandboxes (T4 or CPU, no network), **only I have a Modal account** | **$30/month free credit; workspace budget set to $30** |
| Scoring, practice | Students run their solution **on their own machine**; the outputs are scored by a Modal CPU function (`score_predictions`) that holds the labels | ≈ $0.0001 per score |
| Public task data (kit + dev data) | Hugging Face org **`icaic-upd`**: one dataset repo per task, `icaic-upd/icaic-<task>`, private until the task opens or its contest starts | Free |
| Hidden task data | **Inputs:** Modal Volume `icaic-task-inputs`, and private R2 once somebody practises. **Labels:** Modal Volume `icaic-task-labels` **only**, never released, never in HF or a kit | Free |
| Login | Student number + password (Neon Auth). An admin makes the accounts; there is no sign-up | Free |
| Local testing | Task kit + public data → `icaic test` on the student's own machine (section 8) | $0 |
| Submissions | **Mocks:** one file, `solution.py` or `solution.ipynb`, ≤ 10 MB, on the website or with `icaic submit`. **Practice:** `icaic evaluate` uploads outputs | — |
| Dev compute | Phase 0: my laptop + Modal. Phase 1: students on their laptops + Kaggle + Colab (section 4) | $0 to me |

**Practice vs mocks (the core rule):**
- **Mocks** (a running contest) are graded exactly like ICAIC: the submission runs in a Modal sandbox (T4 if the task needs it, no network, contest time limit). This is the only place student code runs on my compute.
- **Practice** (any other time) never runs student code on my compute. `icaic evaluate` downloads the task's hidden **inputs**, runs the solution locally with the judge's own harness, and uploads only the **outputs**; Modal scores them against the labels. The hidden inputs are **deleted before the solution starts** and never stay on the student's disk (7b). No time or memory limit is enforced (the local time is shown for information only).
- **Labels are never released**, before or after a mock, so practice scores stay meaningful for every task.
- A task that students have **practised on can never be used in a mock** (its hidden inputs have been downloaded). Mocks use fresh tasks; after the mock they open for practice.
- **Interactive tasks** (`lost-in-the-fog`, `interactive: true`): the hidden environment is the answer (`docs/coach.md` §7), so they are practice-only with public environments and scored locally by `icaic test`. No server scoring, never in a mock until the environment runs in a separate process.

Test-score visibility: set by the coach per task (`hidden` / `after_submission` / `after_date` = once a contest with it is final). While test scores are hidden, practice doesn't hand out the test inputs either.

## 3. Architecture
```
                     Hugging Face (one repo per task, private until it opens or its contest starts)
                       kit + data/public
                            │ icaic get / "Download the kit"
                            ▼
 Student machine (laptop / Kaggle / Colab)
    edits solution.py|ipynb, runs icaic test (same harness as the grader, public dev split)
    │ MOCK: website / icaic submit             PRACTICE: icaic evaluate
    │   (the solution file)                      downloads hidden INPUTS (signed R2 link), runs the
    │                                            harness, which deletes them before the solution
    ▼                                            starts, uploads the OUTPUTS
 Next.js on Vercel ──(Neon Auth JWT)──► FastAPI on Render (control plane) ──► Neon (DB + job queue)
    │ reads Neon for every page              ▲
    │                 CLI ──(personal token)─┘
                              │ checks → signed link to put the file in R2 → row → spawn on Modal
               ┌──────────────┴───────────────────────┐
       MOCK: grade()                            PRACTICE: score_predictions()
         (max_containers=4)                       outputs from R2 (no sandbox, no student code)
         ONE sandbox per submission:              labels Volume → validate + score → ≈ $0.0001
         block_network, T4 iff gpu,
         cpu=(0.5,4), mem=(2,32) GiB,
         icaic-task-inputs (read-only)
         NO labels, NO secrets
       → validate + score outside it (labels Volume)
               └──────────────┬───────────────────────┘
                              ▼
             The API asks Modal for the result and writes Neon
             (Modal never calls back and holds no DB secret)

 Publish (`icaic task publish` or the website): package zip → R2 → publish_task() on Modal:
   inputs → icaic-task-inputs; labels + the package → icaic-task-labels ONLY; baseline + reference → min/sc;
   kit → private HF repo; then the zip in R2 is deleted
 Upkeep (`api/ticker.py`, a thread in the API): records results, retries, makes a contest's kits public
   when it starts, finalizes ended contests. It runs while the API is awake; pages do most of it on demand too
```

## 4. Compute: two phases

### Phase 0: development (now, I'm the only user)
Everything runs on **my laptop + my Modal**. No RunPod yet.

| Work | Where | Cost |
|---|---|---|
| The whole platform with demo data: website, API, CLI, judging, contests | Laptop, `make demo` (README) | $0 |
| Unit tests, dry-runs of a task (`icaic task test`, `python -m grader.local …`) | Laptop, `make test` | $0 |
| Test the grading pipeline (sandbox, verdicts, evil suite) | Modal, **CPU sandboxes with tiny demo tasks** (< 1 min each) | ≈ $0.01 per run |
| Test the GPU path (`shapes-demo`, a real T4) | Modal T4, only when that path changes | ≈ $0.05–0.10 per run |
| Try my own ICAIC solutions on a T4 | `modal run` on Modal | ≈ $0.75/h |

- Rule: **develop on CPU and tiny data**, and use the GPU only to prove the GPU path works.
- Expected spend: about **$5–15/month** out of $30. The Modal workspace budget stays at $30 as the hard cap.

### Phase 1: students join (after M3)
| Tool | Job | Who pays |
|---|---|---|
| **Own laptop** | Editor, files, CPU tests (`icaic test`), practice runs (`icaic evaluate`) | Free |
| **Kaggle** notebooks | GPU tests and GPU practice runs on a free T4 (≈ 30 h/week, unverified) | Free |
| **Colab** notebooks | The same notebook cell as on Kaggle (`docs/students.md` §5), on each student's own free or student plan | Free |
| **RunPod** RTX 2000 Ada (~$0.24/h) | Optional, only if Kaggle and Colab run out | Students |
| **My Modal** | **Mock grading** + practice scoring (labels), through the website / CLI | My $30 |

- Practice loop: `icaic get` → edit → `icaic test` (dev split) → `icaic evaluate` (hidden inputs, scored on the server) → repeat.
- Mock loop: `icaic get` → edit → `icaic test` → `icaic submit` → Modal grades on a T4 under contest limits.
- Each student's private GitHub repo carries code between the laptop, Kaggle and Colab; data always comes from `icaic get`.
- One environment everywhere: `grader/image.py` → `requirements-contest.txt` (laptop, Kaggle/Colab `pip install`), `env/Dockerfile` (optional RunPod template).
- Rules: fp16 not bf16 (the T4 has no bf16); on Kaggle set `CUDA_VISIBLE_DEVICES=0` (it gives two T4s, the contest one); no internet at grading. Every account is the student's own: never share my Google, Colab or Modal accounts.
- Students never run code on my Modal outside a mock.
- The Colab command line (`colab run --gpu T4 …`) sends one script and none of its files, so it can't run a task folder: students use a notebook instead.

**Ruled out:** a backup grader (Lightning Studio or self-hosted `worker.py`): practice no longer needs Modal grading, so the credit only has to cover mocks; if a month runs short I raise the Modal budget by $5–10. Also ruled out: SageMaker (Studio Lab closed), Northflank, ClearML, HF ZeroGPU/Jobs, SaladCloud, DigitalOcean GPUs, Render Sandboxes (beta, no GPU, ≈ 2.5× Modal's CPU price), LeetGPU (kernel challenges, not training), a second Modal account (likely against Modal's terms; risks the grading account).

## 5. Repo layout (monorepo)
```
grader/                the judge: Modal app + pure logic (Python 3.13)
  runner.py            Modal functions: grade, score_predictions, export_inputs, publish_task, release_kit
  sandbox/harness.py   runs the solution, in the sandbox and on students' machines; .py and .ipynb entries
  sandbox/outputs_io.py safe outputs: JSON or .npz (allow_pickle=False)
  verdicts.py          classify runs, judge a split (outside the sandbox)
  taskpkg.py           task.yaml schema, package check, pack/unpack
  kit.py, kit_check.py the student kit and its check.py
  local.py             the same pipeline in a subprocess (coach dry-runs + tests; NOT a sandbox)
  image.py             contest image: Python 3.13 + every package version
  tests/               harness, verdicts, kit, CLI; evil.py (adversarial, also run on Modal)
api/                   FastAPI, deployed on Render (render.yaml)
  main.py, auth.py, tasks.py, submissions.py, contests.py, publish.py    the endpoints (section 11)
  scoring.py           points, auto_select_finals, score_task, rank (pure)
  dispatch.py          the one place that talks to Modal     ticker.py  upkeep     quotas.py  every limit
  storage.py (R2), usage.py (cost figures), db.py, admin.py (accounts, tokens, migrate, R2 CORS)
  schema.sql           the data model; idempotent, so it is also the migration
  tests/               against a real Postgres
web/                   Next.js App Router + Neon Auth
cli/                   `icaic`, for students and coaches, with the template of a new task
dev/                   `make demo`: local stand-ins for sign-in, the judge and storage, and demo data
tasks/                 example task packages + README.md
  tabular-demo/        CPU, entry solution.py (binary classification, accuracy)
  jeepney-eta/         CPU, entry solution.py (regression, lower is better)
  shapes-demo/         GPU, entry solution.ipynb (synthetic 32×32 shape images, CNN reference)
  lost-in-the-fog/     interactive, practice only
env/                   generated from image.py: requirements-contest.txt, Dockerfile (optional RunPod template)
docs/                  students.md (sections 4 + 8), coach.md (authoring + publishing + mocks)
Makefile               demo, test, migrate
```

## 6. Task package (written by the coach)
```
task.yaml        id, title, metric, direction (higher|lower), time_limit_s, size_limit_mb (≤10),
                 gpu (bool), test_visibility (hidden|after_submission|after_date),
                 entry: solution.py | solution.ipynb, interactive (bool: practice only, scored locally)
statement.md     rendered on the web (and as <task>.ipynb in the kit, with a "Local testing" cell)
starter/         solution.py or solution.ipynb template
baseline.py      → Min_Score       reference.py → SC_Score   (or .ipynb, matching entry)
grader.py        load_inputs(inputs_dirs: {split: path}, public_dir) -> inputs   # train data + every split
                 run(solution_module, inputs) -> {split: outputs}               # calls the solution's entry points
                 validate(outputs) -> None                                      # per split; raise → PE
                 score(outputs, labels_dir) -> float                            # per split; raw metric
data/public/                          train data + labelled dev split → HF repo (in the kit)
data/private/<split>/{inputs,labels}/ prevalidation, validation, test → Modal Volumes only, never HF
```
- **Time limits:** CPU tasks 15 min (as in the contest); GPU tasks 10 min, with data sized so the reference takes ≤ 6 min on the T4.
- **Where data lives:** the kit and `data/public` come from the task's **HF repo**. Hidden inputs live on the `icaic-task-inputs` Volume, and in the private R2 bucket (served by signed URL) once somebody practises the task. Labels live **only on the `icaic-task-labels` Volume** (never on HF or in a kit, never released).
- **Design rule for coaches:** hidden inputs will reach students in practice, so they must not reveal the labels (no IDs or filenames that encode the answer). The same holds in the real contest, where solutions can read the inputs.
- **`load_inputs` reads everything:** on students' machines the harness deletes the hidden inputs once it returns, so a grader that opens a hidden file later (a memory-mapped array, a lazy image list) fails there. `icaic task test` deletes them the same way, so the coach sees it first.
- **Notebook entry (`entry: solution.ipynb`):** the harness reads the notebook JSON (stdlib, no Jupyter in the image) and runs each code cell, in order, into a module named `solution`, then calls `grader.run(module, inputs)` exactly as for a `.py`. Tracebacks point to the cell and line. Lines starting with `%`/`!` and `%%` cells are skipped and listed. Top-level training counts toward the time limit; `MPLBACKEND=Agg`. Markdown and output cells are ignored. The same code runs in `check.py`, so local and graded behavior match.
- **Publish** (`icaic task publish`, or **Publish** on the website; both end in `publish_task` on Modal): `check_package` → version = sha256 of the package → hidden inputs to the `icaic-task-inputs` Volume, labels and the package itself to the **separate** `icaic-task-labels` Volume → baseline and reference graded like any submission → refuse if any SC ≤ Min or any run isn't OK → kit + `data/public` to a **private** HF repo → store min/sc per split and the reference's time on the judge. Then only coaches see the task, until one opens it for practice or a contest with it starts.

## 7. Grading pipeline (security-critical core)

### 7a. Mock submissions (student code runs on Modal)
1. **Submit (API):** the website and the CLI use the same endpoints and the same checks: user is allowlisted; the contest is running, on the server's clock, and the task is in it (**outside a running contest this refuses**; only coaches may grade a file then, to test a task, and it counts for nothing); fewer than the contest's limit of counted submissions; one file of the entry's type, ≤ size limit; sha256 differs from earlier submissions ("already submitted"); at most 2 being graded and 20 new in 10 minutes. A rejected upload costs $0. The client puts the file straight into R2 with a signed link, then submits it. Neon is the queue (no Redis/Celery).
2. **Dispatch (`api/dispatch.py`):** `grade.spawn(…)` on Modal (its token is a Render secret). If the month's spend (Modal's own total, plus an upper estimate of what ran since) is over the guard ($29), or a run ends with `spend_limit`, the job stays `queued` ("Waiting" on the site) and the ticker starts it once there is room.
3. **One sandbox run per submission** (training happens once): `grader.run` gets the training data plus the prevalidation, validation and test inputs, and returns `{split: outputs}`. The harness validates and saves each split's outputs separately.
4. **Sandbox (Modal):** contest image, `block_network=True`, `gpu="T4"` iff `task.gpu`, `cpu=(0.5, 4)` (Modal counts **physical** cores; 4 ≈ the contest's 8 vCPU), `memory=(2048, 32768)` (request, limit: Modal bills max(request, usage)). In it: the submission, and `icaic-task-inputs` for this task and version, read-only (all splits, the public data, `grader.py`). **No labels, no secrets, no DB.** `harness.py` times from process start (SIGALRM at the limit), loads the entry (`.py` import or `.ipynb` cells), calls `grader.run`, validates, and writes outputs safely.
5. **Score (per split):** outside the sandbox, with the labels Volume. `verdicts.judge`: termination reason / exit code / untrusted `result.json` → verdict; on OK: safe load (size-capped) → `validate` again → `score` → finite check. The API fetches the result and writes Neon. Test scores are stored but shown only when the visibility rules allow.
6. **Status:** `queued → running → done`. A call that Modal lost or cut off is a Crash, so nothing stays `running` for ever.
7. **Verdicts:** ImportError or missing entry point or failed validation → PE; other exceptions (incl. syntax errors in a cell) → RE; timeout → TLE; memory limit or SIGKILL → MLE; platform failures (start_failed, preempted, platform_error, …) → **Crash, retried automatically up to 2 times, not counted**. In-sandbox results can't claim Crash (that would be forgeable).
8. **Feedback:** a run that fails before validation shows the error, the end of the traceback, and exact time and memory. Validation shows the raw metric, with time rounded up to 10 s and memory to 256 MB. Test shows nothing until allowed. The website polls; `icaic submit` waits and prints the same.

**Accepted risk:** student code shares a process with `grader.run`, so it can see every split's inputs (test included) and any interactive environment state. That's the same as the contest. Labels and secrets are never reachable.

### 7b. Practice (student code runs on the student's machine)
1. **Open for practice:** a coach opens a published task (`icaic task open`, or the website); mock tasks open by themselves when their contest is finalized. Never while the task is in a contest that hasn't ended. The first download by a student sets `practice_opened_at`; **from then on the database refuses any version of that task in a contest.**
2. **Download (`icaic evaluate`):** `POST /tasks/{id}/hidden-inputs-link` → 15-min signed R2 URL for `inputs/<task>/<version>/<splits>.zip` (inputs only, exported from Modal on the first request; the test split only once test scores may be shown). Every download is logged per user.
3. **Run locally, without keeping the hidden inputs:** the same harness as `icaic test` and the sandbox. The zip is unpacked into a private temporary folder; the harness deletes them as soon as `grader.load_inputs` has read them, **before any of the student's code runs**; the folder is removed however the run ends (error, Ctrl-C, a killed terminal). Nothing is cached. Local wall time and peak memory are printed for information; nothing is enforced and nothing is reported as TLE/MLE. A local RE/PE is shown immediately and nothing is uploaded.
4. **Upload:** `POST /tasks/{id}/predictions` (zip of the per-split outputs, ≤ 50 MB, sha256 dedup, **30 scored runs per task version**). Stored in R2, row with `kind = predictions`, then `score_predictions.spawn(…)` on Modal.
5. **Score:** the same path as mocks (safe load → `validate` → `score` → finite check), so a forged or malformed upload gets PE/0, never an error on my side. No sandbox, no student code: ≈ 1 s of CPU.
6. **Feedback:** the validation score (raw metric) and prevalidation; test per `test_visibility`. Practice results are marked as practice and appear on the task's practice leaderboard (best validation score per person).

**Accepted risk (practice):** deleting the inputs keeps them away from an honest student's solution, editor and disk. It can't stop somebody determined: the files were on their computer for a moment, the solution's process holds them in memory, and a changed CLI could copy them. Only the labels are truly protected. That only hurts their own practice score. The limit of 30 runs and hidden test scores limit probing the labels.

## 8. Local testing and the `icaic` CLI
**Kit** (`kit.zip` in the task's HF repo; "Download the kit" on the website, or `icaic get`):
```
<task>/
  <task>.ipynb       statement + "Local testing" cell (like the real contest)
  statement.md
  solution.py|ipynb  starter
  check.py           runs the same harness as the grader, in a fresh process
  .icaic/            harness.py, outputs_io.py, the coach's grader.py, task.yaml, manifest.json
  data/public/       can be GBs; from Hugging Face, never through my API
```
- `icaic test` (= `python check.py`, which needs no `icaic`) scores against the **public dev split** and prints verdict, dev score, time vs limit, peak memory. It warns when installed packages differ from `requirements-contest.txt`.
- Local testing needs no internet after download, no Modal, $0. Real T4 timing comes from prevalidation after submitting.

```
icaic login               paste a personal token from the website's Command line page
icaic get <task>          the kit → ./<task>/; run again to update it without losing your solution
icaic test [file]         public dev split, on this machine
icaic evaluate [file]     practice: hidden inputs → run locally → upload outputs → server score (section 7b)
icaic submit [file]       mock: uploads the solution file → same endpoint and checks as the website
icaic status, result <id> last verdicts, one result
icaic task new | test | kit | publish | open | pull | status        for coaches (docs/coach.md)
```
- The CLI reads the token from `ICAIC_TOKEN` when set (Kaggle/Colab secrets), else from `icaic login`.
- Personal tokens: stored hashed, revocable, one per computer.
- Students need no HF account: an open task's repo is public and downloads anonymously. Only I (and later the coach) are members of `icaic-upd`.
- The platform HF token is the fine-grained `pandai-icaic` token, scoped to `icaic-upd` with repo write only (no user, inference, jobs or billing scopes). It lives only in the Modal secret `icaic-hf` (`HF_TOKEN`), used by `publish_task` and `release_kit`; never on Render, Vercel, in a kit or on a student machine.

## 9. Scoring and contest logic (`api/scoring.py`, done)
- `points`: Reference = Min + 0.9(SC − Min); Max = max(Reference, best submission); clamp 0–100; IEEE doubles; failed submissions → 0.
- `auto_select_finals`: explicit picks first; fill by highest valid validation score; ties → later submission; never pick the same one twice.
- `score_task`: the best submission is taken over **selected** submissions only; best of the two per participant; time counts only if the scoring submission beats the baseline; the earlier submission wins a tie.
- `rank`: total desc, then time asc; remaining ties share a rank.
- **Freeze:** after `freeze_at`, the public leaderboard uses only submissions received before the freeze. Participants still see their own raw validation scores; coaches see it live.
- **Finalization** (the ticker, after `end_at`): wait for submissions still being graded → auto-fill selections → take the **already stored** test scores of the selected submissions (no re-run) → rank → set `finalized_at`; the leaderboard unfreezes and the tasks open for practice. Points are computed from stored results whenever a leaderboard is asked for, so a disqualification or a rejudge needs no recomputation step.
- **Replays:** a finished contest on one person's own clock. Their practice runs in that time are ranked among the official results, which stay as they are.

## 10. Data model (Neon, `api/schema.sql`)
`api/schema.sql` is the source: every statement can run again, so applying it (`make migrate`) is the migration.
```
users, api_tokens, sign_in_attempts          accounts (passwords live in Neon Auth), CLI tokens as sha256, sign-in log
tasks, task_versions                         spec, min/sc per split, statement, HF repo and revision, practice_opened_at
publish_jobs                                 one per upload of a package
submissions                                  kind run|predictions, status, verdict, splits {split: {verdict, raw, error}}, team_id?
input_downloads                              who downloaded which hidden inputs, when
contests, contest_tasks                      kind individual|team, times, freeze, limits, pinned versions
contest_teams, contest_team_members          teams of 3, per contest
selections, contest_disqualified             final picks; who is out, and why
clarifications                               questions, answers, announcements
replays                                      a finished contest on one person's own clock
page_views, modal_usage, modal_billing, …    the admin's figures
```
The participant is a user, or in a team contest the team: one code path for both.

## 11. API (FastAPI)
```
GET  /                                (health check, wakes the API; no database)      GET /me
GET  /tasks                           GET /tasks/{id}[?contest]   (version, spec, where its kit is)
POST /tasks/{id}/hidden-inputs-link   (practice: 15-min signed R2 link; sets practice_opened_at)
POST /tasks/{id}/predictions          (practice: a slot for the outputs)              GET /tasks/{id}/leaderboard
POST /submissions                     (a slot for a solution file; mocks, website and CLI)
POST /submissions/{id}/submit         (grades either kind)
GET  /submissions                     GET /submissions/{id}       GET /submissions/{id}/file
PUT  /contests/{id}/selections        {task_id, submission_ids: [≤2]}
GET  /contests/{id}/leaderboard[?as_student]
-- coach/admin --
POST /admin/tasks/uploads             POST|GET /admin/tasks/publish/{job}
POST /admin/tasks/{id}/open           GET /admin/tasks/{id}/package
POST /admin/submissions/{id}/rejudge  PUT|DELETE /admin/contests/{id}/disqualified/{participant}
```
Auth: the website sends the user's Neon Auth JWT (checked against its public keys); the CLI sends a personal token. FastAPI accepts either on every request and takes the role from the database. Uploads and downloads never pass through Vercel or the API: browsers and the CLI use signed R2 links (the API reads a solution file back only to hand it to the judge). Contests, teams, questions and replays are written by the website's server actions, in the database, whose constraints hold the core rule.

## 12. Web pages (Next.js)
```
/                       sign in                        /set-password      after an admin made or reset the account
/home                   the running contest, my recent results
/problems, /problems/[id]    list; statement, kit, commands, my practice results, practice leaderboard
/contests, /contests/[id]    upcoming / running / past; timer, problems, submit, pick 2 finals, freeze banner, replay
/contests/[id]/leaderboard, /contests/[id]/questions
/submissions, /submissions/[id]    per-split verdict, metrics, traceback (polls while running)
/tokens                 "Command line": install the CLI, tokens
/setter                 coaches: problem bank; /setter/problems/[id], /setter/upload, /setter/jobs/[id]
/setter/contests        coaches: create and edit contests, teams, disqualify
/admin                  overview, users, judge cost, traffic, storage, database
```

## 13. Budget and caps
- Modal rates (mid-2026, check the pricing page): T4 $0.59/h, CPU ≈ $0.047/core-hour, memory ≈ $0.008/GiB-hour, billed on max(request, usage). Volumes: 1 TiB/month free. R2 free to 10 GB. Sandboxes request little (0.5 core / 2 GiB) and have high limits (4 cores / 32 GiB).
- **Render free:** 750 instance hours a month **for all free services together**; past that, Render suspends every one of them until the next month. One service kept awake all month uses up to 744 h, so with the dev API beside it a keep-alive ping would shut both down. Asleep costs nothing, so nothing keeps the API awake: the website wakes it when somebody opens a page.
- **Cost per submission** (one run, ~1 min startup included): GPU ≈ $0.09 typical / $0.19 worst; CPU ≈ $0.025 typical / $0.12 worst.
- **What ≈ $26 buys** (after ~$4 for publishing; the API no longer runs on Modal): ~270 GPU or ~950 CPU submissions typical; ~127 GPU / ~200 CPU worst.
- **Practice scoring:** ≈ 1 s of CPU per upload ≈ $0.0001; 4 users × 30 × 20 tasks ≈ $0.25/month. Effectively free.
- **Phase 0 (just me):** no caps for coaches and the admin outside contests; about $5–15/month.
- **Phase 1, one 6-hour individual mock, 3 users, 4 tasks (2 GPU, 2 CPU), caps 6 GPU / 10 CPU per task:** ≈ **$5 typical**, ≈ $14 if every run hits its time limit. Weekly mocks ≈ $20/month typical.
  - Mock caps per participant per task: set on each contest, default 6 GPU / 10 CPU; `max_containers = 4`.
  - **Budget guard:** Modal runs start only while the month's spend is under $29; above it, mock submissions wait until I raise the Modal budget by $5–10 (`MODAL_BUDGET_GUARD` on Render and Vercel moves the guard).
  - Over about 6 users, weekly mocks don't fit in $30 → mocks every 2 weeks, tighter caps, pay-as-you-go, or sponsored credits (ask Modal about academic credits).
- GPU testing is **not** on my Modal (section 4).
- Every other limit is a constant in `api/quotas.py`; the Modal workspace budget of $30 is the hard cap.

## 14. Security checklist
Ticked: built, and covered by a test or a check that ran on this laptop. Open: built, but only a run on Modal or on the deployed site can prove it.

- [ ] Labels Volume is never mounted in a sandbox; secrets are never passed to a sandbox. (`evil`: labels, environment)
- [ ] `block_network=True` on every student sandbox. (`evil`: network)
- [ ] Memory limit, wall-clock kill and a read-only inputs Volume in the real sandbox. (`evil`: 40 GB, endless loop, tampering)
- [x] Hidden data never in a kit; the kit is all that goes to HF.
- [ ] An HF repo is private until its task opens or its contest starts; the HF token is scoped to `icaic-upd` only.
- [x] Outputs only as JSON or `.npz` (`allow_pickle=False`), size-capped, re-validated outside.
- [x] Upload: one file of the entry's type, size cap, sha256 checked; packages: no `..`, no links, size cap.
- [x] Every API route except the health check asks for the JWT or a personal token, and checks the role; contest routes check time windows on the server's clock.
- [x] Personal tokens stored hashed, revocable.
- [x] Modal has no DB secret and never calls the API.
- [x] R2: objects only via short-lived signed URLs; **no labels in R2 once a publish is over** (the uploaded package holds them; it is deleted when publishing ends); hidden-input links only for practice-open tasks and logged per user.
- [x] No version of a task with `practice_opened_at` set can be in a contest (checked in the database).
- [x] Practice uploads: size cap, safe load (`allow_pickle=False`), re-validated, scored only on Modal; coach `grader.py` never runs on Render.
- [x] Hidden test scores never returned before the policy allows; SC only to coaches (checked on the server, not in the UI).
- [x] Only accounts an admin made can sign in, checked at sign-in **and** in the API; 10 failed tries lock a number for a while.
- [x] `icaic evaluate`: the solution never sees the hidden files, and nothing stays on disk after a stopped, failed or finished run.

## 15. Milestones (solo, about 8 weeks)
Ticked: built and checked on this laptop (`make test`, `make demo`). What is open needs Modal, the deployed site or real people.

**M1, foundations (week 1)**
- [x] Scoring + tests (rulebook examples 79.3651 / 74.0741)
- [x] `taskpkg.py`, `sandbox/harness.py`, `sandbox/outputs_io.py`, `verdicts.py`
- [x] All-splits contract (`load_inputs`/`run` → `{split: outputs}`) + `entry`
- [x] Notebook entry in `harness.py` (cells → module, magics skipped)
- [x] `local.py` + tests of the harness and the verdicts (.py and .ipynb)
- [x] `tasks/README.md`, `tabular-demo` with baseline and reference, `check.py`
- [x] `image.py` + generated `env/requirements-contest.txt`, `env/Dockerfile`
- *Exit:* `pytest` green; `python -m grader.local tasks/tabular-demo tasks/tabular-demo/reference.py` prints OK and a score per split. **Done.**

**M2, grader on Modal (weeks 2–3)**
- [x] `runner.py`: `grade` (one sandbox per submission), `score_predictions`, Volumes, Crash retry. A first version published `tabular-demo` on Modal on Dec 19; this one has only run locally
- [x] `publish_task` (hidden → Volumes, kit → HF, reference time); `shapes-demo` GPU task with `entry: solution.ipynb`
- [ ] `modal deploy grader/runner.py`, then the adversarial suite: `modal run grader/runner.py::evil` (≈ $0.10)
- [ ] `shapes-demo` on a real T4
- *Exit:* `modal run grader/runner.py::grade_file …` returns the correct verdicts; publishing computes min/sc.

**M3, website + Modal path (weeks 4–5)**
- [x] Neon schema; FastAPI; R2 storage; sign-in and roles
- [x] Dispatcher (Modal run + score); the ticker (results, retries, finalization)
- [x] Upload, submissions, polling, test visibility
- [x] "Download the kit"; one HF repo per task
- [x] Next.js: sign-in, `/problems`, `/problems/[id]`, `/submissions/[id]`
- [ ] Migrate the Neon branches (Dev first), deploy the API and the website
- *Exit:* as admin, download kit → `check.py` locally → upload → verdict, on both demo tasks, in production.

**M4, practice + students join (week 6)**
- [x] Practice: `practice_opened_at`, hidden-inputs link, predictions, scoring, practice leaderboard, contest check
- [x] `icaic` CLI (`login`, `get`, `test`, `evaluate`, `submit`, `status`) + personal tokens + `/tokens` + `ICAIC_TOKEN`
- [x] `docs/students.md`: laptop, Kaggle and Colab
- [ ] The notebook cell on a real Kaggle and Colab T4
- *Exit:* **invite the team**; 3 real users get practice scores on both demo tasks with `icaic evaluate`.

**M5, mock contests (week 7)**
- [x] Contests, freeze, selections, finalization, leaderboard, team mode, mock caps (per contest), budget guard; tasks open for practice after finalization
- [x] Questions and announcements; replays of finished contests
- *Exit:* a 30-minute dry-run mock with 3 accounts matches a hand calculation. (A test does this with three participants; the real one is open.)

**M6, coach tools and hardening (week 8)**
- [x] Publish page, rejudge, contests, teams, accounts, usage pages, `docs/coach.md` (incl. the "inputs must not reveal labels" rule and "practice-opened tasks can't be mocked")
- *Exit:* the coach publishes a new task alone, from package to live, in under an hour.

*(The old M7 backup grader is dropped: practice doesn't use Modal grading, so the credit only covers mocks.)*

## 16. Verification
- `make test`: scoring (rulebook examples, ties, clamping, ranking); verdicts; the harness on good, RE, PE, TLE and NaN solutions, as `.py` and as `.ipynb` (magics skipped, the traceback names the cell); the API against a real Postgres (contest window, caps, freeze, finals, teams, replays, budget guard, visibility); the CLI against a local stand-in; ruff, TypeScript, ESLint.
- **Adversarial (`grader/tests/evil.py`):** what needs no sandbox runs in `make test` (`import tensorflow` → PE; wrong shape or NaN → PE; endless loop → TLE; forged result claiming Crash → counted RE; pickles and zip bombs → refused; stdout spam → no effect). `modal run grader/runner.py::evil` runs all of it in real sandboxes, with the rest: labels not found, no network, 40 GB → MLE, no secrets in the environment.
- **Publishing:** baseline normalizes to 0 and reference to 100 (clamped) on validation; hidden files absent from the kit.
- **Local = graded:** the same solution gets the same verdict and score from `icaic test`, `icaic evaluate` and the judge (deterministic solutions).
- **Practice safety:** the exporter never mounts the labels; forged predictions (wrong keys, NaN, pickle, too large) → PE / 0 / refused; a practice-opened task can't be added to a contest; `/submissions` refuses students outside a running contest; hidden inputs are gone before the solution starts and after every kind of ending.
- **Budget guard:** at the guard, mock submissions wait; once it is raised, the ticker starts them.
- **By hand, on `make demo`:** a student, a setter and an admin through every page at phone, tablet and desktop size.
- **End to end, still to do on the deployed site:** 3 accounts (two individuals, one team), practice with `icaic evaluate`, mock uploads (web + CLI), queued → verdict, freeze and finals, leaderboard vs hand calculation, Modal's dashboard vs `/admin/modal`.

## 17. Risks and open questions
- **Coach bandwidth:** tasks are the real bottleneck. Mitigation: the example tasks double as templates, `docs/coach.md`, and the publish check catches mistakes.
- **Version drift:** contest package versions must exist on PyPI for Python 3.13; check when changing `image.py`.
- **Modal T4 availability** during mocks: GPU scheduling timeouts map to Crash and are retried; the fallback is a rejudge after the contest.
- **Budget overrun:** hard cap at $30; per-contest mock caps; the budget guard makes mock submissions wait instead of failing them; practice doesn't depend on the credit beyond ≈ $0.0001 per score.
- **Practice is trust-based:** hidden inputs reach the student's computer for a moment, so somebody determined can copy them, hand-label or edit outputs. Only labels are protected. Practice-opened tasks are never used in a mock, so this can't affect a mock.
- **Interactive tasks:** practice-only with public environments until the environment runs in a separate process (`docs/coach.md` §7).
- **Render free tier:** sleeps after 15 min; 512 MB RAM (the API only checks, stores and dispatches). Pages open at once, because the website reads the database itself, but the first submission after a quiet spell can wait about a minute. While the API sleeps nobody records results or finalizes a contest; that catches up as soon as somebody opens the site.
- **Dev and production share** the R2 bucket, the Modal app and Volumes, and the HF org; only the database is separate. Publishing on Dev replaces the "current" inputs and the kit of a task with the same id.
- **Timing:** practice times are local and not comparable to the T4. Students check real T4 timing on Kaggle or Colab; the mock is the real check.
- **Large public datasets:** served by HF, not my API; check HF repo size limits per task.
- **Kaggle/Colab terms:** used only for each student's own development, never as a grading backend.

## 18. Changed while building (Dec 23–24)
Where the build differs from the plan before it, and why. Each can be changed back.

| Before | Now | Why |
|---|---|---|
| 10-min keep-alive ping of the API | The website wakes the API when a page opens | Free hours are shared by all services: a ping uses up to 744 of the 750 |
| Google login, allowlist | Student number + password; an admin makes the accounts | Already built and in use before this |
| Hidden inputs cached in `~/.cache/icaic` | Never kept: deleted before the solution starts, and after every run | Asked for: hide the hidden test cases as well as possible |
| Practice downloads every split | The test split only once test scores may be shown | Otherwise the test inputs are out before their scores are |
| A published task is open for practice | A coach opens it, or its contest's end does | A task meant for a mock would be burnt by the first download |
| Kits public on HF at once | Private until the task opens or its contest starts; `icaic task kit` for a blind solve | Anyone could read next week's mock on Hugging Face |
| Hidden inputs copied to R2 when publishing | Copied on the first practice request | A mock's inputs then never leave Modal |
| The package stays in R2 | Kept on the labels Volume; the upload is deleted | It holds the labels |
| `/internal/*` endpoints, a cron tick, Modal posting results | A thread in the API asks Modal | One secret and one public surface less |
| SQLAlchemy + Alembic | One SQL file that can be applied again and again | Already so; one person changes the schema |
| Fixed teams | Teams belong to a contest | Line-ups change between mocks |
| — | Replays: a finished contest on one's own clock | From the original brief ("virtual contests") |
