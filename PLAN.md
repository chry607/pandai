# ICAIC Training Platform (UPD): Build Plan

## 1. Context
ICAIC has no practice platform like Codeforces. UP Diliman's ICAIC group (10–20 students and a coach) needs a website that reproduces the real contest:
- Coach-written tasks; students submit `solution.py` or `solution.ipynb` (CNN-style tasks), as the task requires.
- Grading on a T4 with no network and a wall-clock limit.
- Prevalidation, validation and test results, with the contest verdicts (OK/RE/TLE/MLE/PE/Crash).
- 30 submissions per task, picking 2 final submissions, the leaderboard freeze, baseline→SC normalization.
- Practice mode and timed mock contests (individual and team).

One developer (me), 1–2 months. **Goal:** the team practices on contest-identical grading every week, and the coach can publish a task in under an hour.

**Non-goals (v1):** hosted dev boxes, git-based submission, ratings, plagiarism detection, a public sign-up page, ClearML or W&B integration.

## 2. Decisions and costs

| Piece | Choice | Cost to me |
|---|---|---|
| Website | Next.js (App Router) on Vercel | Free tier |
| API (control plane) | FastAPI on **Render** (free web service), **outside Modal** so it stays up when the credits run out | Free (750 h/month; a 10-min keep-alive ping) |
| Database + job queue | Neon Postgres | Free tier |
| File storage | **Cloudflare R2**: submissions, plus a private copy of hidden data for the backup worker | Free to 10 GB, then ≈ $0.015/GB-month |
| Grading, primary | Modal Sandboxes (T4 or CPU, no network), **only I have a Modal account** | **$30/month free credit; workspace budget set to $30** |
| Grading, backup | Lightning AI worker (Docker `--network none`), used when the Modal credit runs out | Free (CPU Studio); GPU only with Lightning credits |
| Public task data (kit + dev data) | Hugging Face public dataset repo per task | Free |
| Hidden task data (inputs + labels) | **Modal Volumes** (primary) + **private R2 bucket** (backup worker); never on HF, never in a kit | Free / ≈ $1/month |
| Login | Google, limited to `@up.edu.ph`, plus an allowlist | Free |
| Local testing | Task kit + public data → `check.py` on the student's own machine (section 8) | $0 |
| Submissions | Web upload now; `icaic submit` CLI when students join. Entry file `solution.py` or `solution.ipynb`, ≤10 MB | — |
| Dev compute | Phase 0: my laptop + Modal. Phase 1: students on Lightning + RunPod (section 4) | $0 to me |

Test-score visibility in practice: set by the coach per task (`hidden` / `after_submission` / `after_date`).

## 3. Architecture
```
                    Hugging Face (public repo per task)
                      kit + data/public
                           │ icaic get / "Download kit"
                           ▼
Student machine (laptop / Lightning / RunPod)
   edits solution.py|ipynb, runs check.py (same harness as the grader, public dev split)
   │ web upload / icaic submit
   ▼
Next.js on Vercel ──(5-min JWT)──► FastAPI on Render (control plane) ──► Neon (DB + job queue)
   (pages, Google login)  CLI ──(personal token)──┘
                            │ checks → zip to R2 → row `queued`
                            │ dispatcher: Modal spend < cap → push to Modal
                            │             otherwise         → stays queued for the backup worker
             ┌──────────────┴───────────────────────┐
     PRIMARY: Modal executor                 BACKUP: Lightning worker (pulls jobs)
     run_submission(id) (max_containers=4)   worker.py claims a job (SKIP LOCKED)
       zip from R2 → ONE sandbox:              zip + hidden inputs from R2 (cached)
       block_network, T4 iff gpu,              → Docker --network none, 4 CPU, 32 GB,
       cpu=(0.5,4), mem=(2,32) GiB,              same contest image (env/Dockerfile)
       task-inputs Volume (read-only)          scores on the host, outside the container
       NO labels, NO secrets                   (labels from the private R2 bucket)
     score_submission (labels Volume)
             └──────────────┬───────────────────────┘
                            ▼
           POST /internal/jobs/{id}/result (executor token) → API writes Neon
           (the API is the only writer; executors hold no DB secret)

Publish (me, `modal run`): task package → public part to HF; hidden inputs → task-inputs Volume +
  R2 private; labels → task-labels Volume + R2 private (separate prefix/key) → baseline + reference → min/sc
Keep-alive: cron-job.org / GitHub Actions hits GET /internal/tick every 10 min
  → keeps Render awake + runs finalization, dispatcher retries, stale-job reaper
```

## 4. Compute: two phases

### Phase 0: development (now, I'm the only user)
Everything runs on **my Modal + my laptop**. No Lightning, no RunPod yet.

| Work | Where | Cost |
|---|---|---|
| Write code, unit tests, CPU dry-runs (`python -m grader.local …`) | Laptop | $0 |
| Test the grading pipeline (sandbox, verdicts, evil suite) | Modal, **CPU sandboxes with tiny demo tasks** (< 1 min each) | ≈ $0.01 per run |
| Test the GPU path (`shapes-demo`, a real T4) | Modal T4, only when that path changes | ≈ $0.05–0.10 per run |
| Try my own ICAIC solutions on a T4 | `modal run` on Modal | ≈ $0.75/h |
| FastAPI + website dev | Laptop (`uvicorn`, `next dev`); Render + Vercel deploys for end-to-end checks | $0 |

- Rule: **develop on CPU and tiny data**, and use the GPU only to prove the GPU path works.
- Expected spend: about **$5–15/month** out of $30. The Modal workspace budget stays at $30 as the hard cap.
- Lightning credits stay unused until students join (check their expiry date).

### Phase 1: students join (after M3)
| Tool | Job | Who pays |
|---|---|---|
| **Lightning AI** free CPU Studio | Editor, files, CPU tests; GPU tests on a T4 using its free credits | Free |
| **RunPod** RTX 2000 Ada (~$0.24/h, 16 GB) | GPU tests once Lightning credits run out | Students (or a team account I fund) |
| **My Modal** | **Grading only**, through the website / CLI | My $30 |
| **My Lightning Studio** | **Backup grader** (`worker.py`) when the Modal credit runs out | Free (CPU) |

- Student loop: `icaic get` → edit → `icaic test` (CPU) → GPU test if needed (Lightning T4, else a RunPod pod from the `icaic-contest` template, then **terminate**) → `icaic submit` → Modal grades.
- Each student's private GitHub repo carries code between Lightning and RunPod; data always comes from `icaic get`.
- One environment everywhere: `grader/image.py` → `requirements-contest.txt`, `setup_lightning.sh`, `env/Dockerfile` (RunPod template).
- Rules: fp16 not bf16 (the T4 has no bf16); the task page shows the reference time on the T4 vs the RTX 2000 Ada; no internet at grading.
- Students never test on my Modal: 4 users × ~20 GPU-h of testing ≈ $60/month, far over budget.
- GPU testing cost per student after Lightning credits: ≈ 20 h/month ≈ **$4–6/month** on RunPod.

**Ruled out:** SageMaker (Studio Lab closed, paid Studio bills my card), Northflank, ClearML, HF ZeroGPU/Jobs, SaladCloud, DigitalOcean GPUs (RTX 4000 Ada $0.76/h, bills when powered off). Kaggle stays an optional free T4 for students.

## 5. Repo layout (monorepo)
```
grader/                Modal app + pure logic (Python 3.13)
  scoring.py           normalize, auto_select_finals, finalize_task, rank (pure)            [done]
  taskpkg.py           task.yaml schema + package check                                    [done, needs entry + all splits]
  verdicts.py          classify sandbox runs, judge a split (outside the sandbox)           [written]
  sandbox/harness.py   runs INSIDE the sandbox (and in check.py); .py and .ipynb entries    [written, needs all splits + ipynb]
  sandbox/outputs_io.py safe outputs: JSON or .npz (allow_pickle=False)                     [written]
  local.py             run a submission with a subprocess (coach dry-runs + tests; NOT a sandbox)
  image.py             contest image: Python 3.13 + appendix package versions
  runner.py            Modal functions: run_submission, score_submission, publish_task (results posted to the API)
  db.py                minimal SQL the grader needs (status/verdict writes)
  tests/               test_scoring, test_verdicts, test_harness (local), evil/ (adversarial)
api/                   FastAPI + SQLAlchemy + Alembic, deployed on Render (render.yaml)
  main.py, auth.py, routes/{tasks,submissions,contests,tokens,admin,internal}.py,
  kit.py, storage.py (R2), dispatch.py (Modal vs backup), models.py, migrations/
worker/                backup grader for a Lightning Studio: worker.py (claim → Docker run → score → post)
web/                   Next.js App Router + Auth.js (Google)
cli/                   `icaic` CLI (Phase 1): login, get, test, submit, status
tasks/                 example task packages + README.md (the spec)
  tabular-demo/        CPU task, entry solution.py (binary classification, accuracy)
  shapes-demo/         GPU task, entry solution.ipynb (synthetic 32×32 shape images, CNN reference)
env/                   generated from image.py: requirements-contest.txt, setup_lightning.sh,
                       Dockerfile (→ GHCR icaic-contest = RunPod template)
docs/                  students.md (sections 4 + 8), coach.md (authoring + publishing)
```

## 6. Task package (written by the coach)
```
task.yaml        id, title, metric, direction (higher|lower), time_limit_s, size_limit_mb (≤10),
                 gpu (bool), test_visibility (hidden|after_submission|after_date),
                 entry: solution.py | solution.ipynb
statement.md     rendered on the web (and as <task>.ipynb in the kit, with a "Local testing" cell)
starter/         solution.py or solution.ipynb template
baseline.py      → Min_Score       reference.py → SC_Score   (or .ipynb, matching entry)
grader.py        load_inputs(inputs_dirs: {split: path}, public_dir) -> inputs   # train data + every split
                 run(solution_module, inputs) -> {split: outputs}               # calls the solution's entry points
                 validate(outputs) -> None                                      # per split; raise → PE
                 score(outputs, labels_dir) -> float                            # per split; raw metric
data/public/                          train data + labelled dev split → HF public repo
data/private/<split>/{inputs,labels}/ prevalidation, validation, test → Modal Volumes only, never HF
```
- **Time limits:** CPU tasks 15 min (as in the contest); GPU tasks 10 min, with data sized so the reference takes ≤ 6 min on the T4.
- **Where data lives:** the kit and `data/public` come from the **HF public repo**. Hidden inputs and labels exist **only on Modal Volumes and the private R2 bucket** (never on HF, never in a kit).
- **Notebook entry (`entry: solution.ipynb`):** the harness reads the notebook JSON (stdlib, no Jupyter in the image) and runs each code cell, in order, into a module named `solution` (`exec(compile(src, "solution.ipynb:cell N", "exec"), module.__dict__)`), then calls `grader.run(module, inputs)` exactly as for a `.py`. Tracebacks point to the cell and line. Lines starting with `%`/`!` and `%%` cells are skipped and listed in the prevalidation log. Top-level training counts toward the time limit; `MPLBACKEND=Agg`. Markdown and output cells are ignored. The same code runs in `check.py`, so local and graded behavior match.
- **Publish** (`publish_task(task_dir)`, run with `modal run` from my machine; later an admin upload page): `check_package` → version = sha256 of the package → kit + `data/public` to the HF public repo → hidden inputs to the `task-inputs` Volume (`/<task>/<version>/<split>`), labels to the **separate** `task-labels` Volume, and both to the **private R2 bucket** (separate `inputs/` and `labels/` prefixes) for the backup worker → run baseline and reference through the normal path → store min/sc per split and the reference's T4 time → refuse if any SC ≤ Min or any run isn't OK.

## 7. Grading pipeline (security-critical core)
1. **Submit (API):** web (5-min JWT) and CLI (personal token) hit the same endpoint and the same checks: user is allowlisted; task or contest is open; fewer than 30 counted submissions; ≤ size limit; contains the task's entry file; only `.py`, `.ipynb` and small data files; quota / mock caps / budget reserve have room; sha256 differs from earlier submissions ("already submitted"). A rejected upload costs $0. Save the zip to R2, insert a `queued` row, then **dispatch** (below). Neon is the queue (no Redis/Celery).
2. **Dispatch (`api/dispatch.py`):** if this month's estimated Modal spend (from `gpu_usage`) is under the cap ($29), call the deployed Modal function `run_submission.spawn(id)` (Modal token is a Render secret) and set `executor = modal`. Otherwise leave the job `queued` for the backup worker. If a Modal run ends with `spend_limit`, the job goes back to `queued` (Crash, not counted) and the backup picks it up. GPU jobs are claimed only by a worker started with `--gpu`; otherwise they wait and show "waiting for GPU grading (resets <date>)".
3. **One sandbox run per submission** (training happens once): `grader.run` gets the training data plus the prevalidation, validation and test inputs, and returns `{split: outputs}`. The harness validates and saves each split's outputs separately.
4. **Sandbox (Modal):** contest image, `block_network=True`, `gpu="T4"` iff `task.gpu`, `cpu=(0.5, 4)` (Modal counts **physical** cores; 4 ≈ the contest's 8 vCPU), `memory=(2048, 32768)` (request, limit: Modal bills max(request, usage)), `timeout = limit + 60 s`. Mounts: the submission (downloaded from R2 by the runner, copied in), `task-inputs` for this task/version (all splits, read-only), `grader.py`. **No labels, no secrets, no DB.** `harness.py` times from process start (SIGALRM at the limit), loads the entry (`.py` import or `.ipynb` cells), calls `grader.run`, validates, and writes outputs safely.
5. **Backup run (Lightning `worker.py`), on demand:** the free plan sleeps a Studio after 10 min idle and an idle poller doesn't count as activity, so the Studio is **not** kept always on. When a job lands in the backup queue, the API (or `/internal/tick`) wakes the Studio with the Lightning SDK (Lightning API key = Render secret) and starts `worker.py`; the worker drains the queue, exits after ~5 min with no jobs, and the Studio goes back to sleep. Docker images don't survive sleep, so the worker pulls `icaic-contest:cpu` (same pinned versions, CPU-only torch, much smaller) from GHCR on each wake. The worker claims a job with `POST /internal/jobs/claim` (`SELECT … FOR UPDATE SKIP LOCKED`, heartbeat every 30 s), downloads the zip and the task's hidden inputs from R2 (cached per task version), runs the same harness in `docker run --network none --memory 32g --cpus 4 --read-only` with the `icaic-contest:cpu` image, as a non-root user, with only the submission and inputs mounted. The worker token and labels stay on the host. The website marks these "graded on backup (CPU, 4 cores)".
6. **Score (per split):** on Modal, the `score_submission` function with the labels Volume; on the backup, the worker host outside the container with labels from R2. Same `verdicts.judge_stage` code in both. Results go to `POST /internal/jobs/{id}/result` (executor token); the API writes Neon. `verdicts.judge_stage`: termination reason / exit code / untrusted `result.json` → verdict; on OK: safe load (size-capped) → `validate` again → `score` → finite check. Test scores are stored but shown only when the visibility rules allow.
7. **Status:** `queued → running → scoring → done`; Crash → retry; claims with no heartbeat for 2 min → back to `queued` (reaper in `/internal/tick`).
8. **Verdicts:** ImportError or missing entry point or failed validation → PE; other exceptions (incl. syntax errors in a cell) → RE; timeout → TLE; memory limit or SIGKILL → MLE; platform failures (start_failed, preempted, platform_error, …) → **Crash, retried automatically up to 2 times, not counted**. In-sandbox results can't claim Crash (that would be forgeable).
9. **Feedback:** prevalidation shows the traceback, exact time and memory. Validation shows the raw metric, with time rounded up to 10 s and memory to 256 MB. Test shows nothing until allowed. The website polls; `icaic submit` waits and prints the same.

**Accepted risk:** student code shares a process with `grader.run`, so it can see every split's inputs (test included) and any interactive environment state. That's the same as the contest. Labels and secrets are never reachable.

## 8. Local testing and the `icaic` CLI
**Kit** (`GET /tasks/{id}/kit.zip`, also pushed to the HF public repo):
```
<task>/
  <task>.ipynb       statement + "Local testing" cell (like the real contest)
  solution.py|ipynb  starter
  check.py           runs the same harness as the grader, in a fresh process
  .icaic/            harness.py, outputs_io.py, the coach's grader.py, task.yaml, manifest.json
  data/public/       from the HF public repo (can be GBs; never through my API)
```
- `check.py` scores against the **public dev split** and prints verdict, dev score, time vs limit, peak memory. It warns when installed packages differ from `requirements-contest.txt` and when `manifest.json` (task version + data hashes) is outdated.
- Local testing needs no internet after download, no Modal, $0. Real T4 timing comes from prevalidation after submitting.

**Phase 0 (now):** "Download kit" button on the task page + HF public repo. Enough for me alone.

**Phase 1 (students join), `icaic` CLI** (~2–3 days, reuses the harness and the submit endpoint):
```
icaic login              paste a personal token from /settings/tokens
icaic get <task>         kit from the API + data/public from HF → ./<task>/
icaic test               = python check.py
icaic submit             uploads the entry file → same endpoint and checks as the web upload
icaic status             last verdicts
```
- Personal tokens: stored hashed, revocable, scope read-tasks + submit. A `gh`-style device flow can come later.
- Students get read access to the public HF repos only (HF org read-only team). The platform HF token never leaves the server.
- Fallback without install: "Copy command" (`curl` with a 15-min signed URL), handy on RunPod.

## 9. Scoring and contest logic (`grader/scoring.py`, done)
- `normalize`: Reference = Min + 0.9(SC − Min); Max = max(Reference, Max_Submission); clamp 0–100; IEEE doubles; failed submissions → 0.
- `auto_select_finals`: explicit picks first; fill by highest valid validation score; ties → later submission; never pick the same one twice.
- `finalize_task`: Max_Submission over **selected** submissions only; best of the two per participant; time counts only if the scoring submission beats the baseline; the earlier submission wins a tie.
- `rank`: total desc, then time asc; remaining ties share a rank.
- **Freeze:** after `freeze_at`, the public leaderboard uses only submissions received before the freeze. Participants still see their own raw validation scores.
- **Finalization** (run by `/internal/tick` every 10 min, after `end_at`): wait for queued submissions → auto-fill selections → take the **already stored** test scores of the selected submissions (no re-run) → normalize → rank → set `finalized_at`; the leaderboard unfreezes.

## 10. Data model (Neon, Alembic)
```
users(id, email unique, name, role student|coach|admin, allowlisted bool, created_at)
api_tokens(id, user_id, token_hash, name, created_at, last_used_at, revoked_at)
teams(id, name)            team_members(team_id, user_id)
participants(id, kind individual|team, user_id?, team_id?)          -- one row per user, one per team
tasks(id slug, title, current_version_id)
task_versions(id, task_id, content_sha256, hf_public_revision, spec jsonb, min_by_split jsonb, sc_by_split jsonb,
              reference_t4_s, published_at, published_by)
contests(id, title, kind individual|team, start_at, end_at, freeze_at, finalized_at)
contest_tasks(contest_id, task_version_id, position)
submissions(id, participant_id, task_version_id, contest_id?, sha256, artifact_key (R2), entry,
            status queued|running|scoring|done, verdict, counted bool, attempt int, received_at,
            executor modal|lightning, claimed_by, heartbeat_at, needs_gpu bool,
            wall_s, rss_mb, gpu_mb, est_cost_usd,
            splits jsonb  -- {prevalidation|validation|test: {verdict, raw, hib, error}})
selections(participant_id, contest_id, task_version_id, submission_id)   -- ≤2, enforced in API
gpu_usage(user_id, week_start, gpu_seconds, cpu_seconds, est_cost_usd)
```
Everything is keyed by `participant`, so practice, individual contests and team contests share one code path. In practice mode each user's individual participant is used.

## 11. API (FastAPI)
```
GET  /me
GET  /tasks                          GET /tasks/{id}            GET /tasks/{id}/kit.zip
POST /tasks/{id}/kit-link            (15-min signed URL for "Copy command")
POST /tasks/{id}/submissions         (multipart; optional contest_id)   ← web and CLI
GET  /tasks/{id}/submissions?mine    GET /submissions/{id}
GET  /tasks/{id}/leaderboard         (best validation score per participant)
GET  /contests                       GET /contests/{id}         GET /contests/{id}/leaderboard
PUT  /contests/{id}/tasks/{task}/selections   {submission_ids: [≤2]}
GET/POST/DELETE /me/tokens           (personal tokens for the CLI, Phase 1)
-- coach/admin --
POST /admin/tasks/publish (v1 = `modal run` from my machine)     POST /admin/submissions/{id}/rejudge
CRUD /admin/contests  /admin/teams  /admin/allowlist
GET  /admin/usage                    (Modal spend estimate, budget reserve, per-user quota, backup queue)
-- internal (executor token) --
POST /internal/jobs/claim            (backup worker; returns job + R2 signed URLs)
POST /internal/jobs/{id}/heartbeat   POST /internal/jobs/{id}/result   (Modal + worker)
GET  /internal/tick                  (keep-alive ping: finalization, reaper, dispatcher retries)
```
Auth: Next.js `/api/token` mints an HS256 JWT (5 min, `sub`=email, `role`); the CLI sends a personal token. FastAPI accepts either on every request; internal routes accept only executor tokens (one for Modal, one for the worker). The browser calls the Render API directly (CORS limited to the Vercel domain), because Vercel's body limit is smaller than 10 MB; the API streams uploads to R2.

## 12. Web pages (Next.js)
```
/                       dashboard: open contests, recent submissions, quota left
/tasks                  task list (solved / attempted badges)
/tasks/[id]             statement, Download kit, reference time (T4 / RTX 2000 Ada), upload, my submissions, leaderboard
/submissions/[id]       per-split verdict, metrics, prevalidation log (polls while running)
/contests               upcoming / running / past
/contests/[id]          arena: timer, tasks, submissions, pick 2 finals, freeze banner
/contests/[id]/leaderboard   frozen/final, normalized scores (4 decimals)
/settings/tokens        CLI tokens (Phase 1)
/admin/*                publish task, contests, teams, allowlist, rejudge, usage
```

## 13. Budget and quotas
- Modal rates (mid-2026, check the pricing page): T4 $0.59/h, CPU ≈ $0.047/core-hour, memory ≈ $0.008/GiB-hour, billed on max(request, usage). Volumes: 1 TiB/month free. Render free (750 h/month = one service 24/7), R2 free to 10 GB. Sandboxes request little (0.5 core / 2 GiB) and have high limits (4 cores / 32 GiB).
- **Cost per submission** (one run, ~1 min startup included): GPU ≈ $0.09 typical / $0.19 worst; CPU ≈ $0.025 typical / $0.12 worst.
- **What ≈ $26 buys** (after ~$4 for publishing; the API no longer runs on Modal): ~270 GPU or ~950 CPU submissions typical; ~127 GPU / ~200 CPU worst.
- **Phase 0 (just me):** no quotas for the admin; about $5–15/month.
- **Phase 1 (4 users, weekly 6-hour mock + practice):** ≈ $4 fixed + ≈ $10 mocks + ≈ $8 practice ≈ **$22/month typical** (worst case can exceed $30, hence the guards below).
  - Mock caps per task: 8 GPU / 15 CPU submissions; `max_containers = 4`; practice GPU paused while a mock is running.
  - Practice quotas per user per week: 40 GPU-minutes, 20 CPU submissions.
  - **Rolling mock reserve:** practice is accepted on Modal only while `spent_this_month + mocks_left × $4 < $29`; past that, practice CPU jobs go to the backup worker and practice GPU jobs wait.
  - **When the credit runs out:** the site stays up (Render); CPU grading continues on the Lightning backup; GPU grading waits for the reset, unless I start the worker in a GPU Studio (`--gpu`, spends Lightning credits) or raise the Modal budget by $5–10.
  - Mock tasks become next week's practice tasks (publishing paid once).
  - Over about 6 users, weekly mocks plus practice don't fit in $30 → mocks every 2 weeks, pay-as-you-go, a self-hosted CPU worker (Docker `--network none`), or sponsored credits.
- GPU testing is **not** on my Modal (section 4).
- All quota numbers are constants in one module; the Modal workspace budget of $30 is the hard cap.

## 14. Security checklist
- [ ] Labels Volume is never mounted in a sandbox; secrets are never passed to a sandbox.
- [ ] `block_network=True` on every student sandbox.
- [ ] Hidden data never on HF or in a kit; students' HF access is read-only on public repos.
- [ ] Outputs only as JSON or `.npz` (`allow_pickle=False`), size-capped, re-validated outside.
- [ ] Upload: zip-slip check, size cap, file-count cap, allowed extensions, entry file present.
- [ ] Every API route checks the JWT or personal token and the role; contest routes check time windows server-side.
- [ ] Personal tokens stored hashed, revocable.
- [ ] Executor tokens (Modal, worker) only accepted on `/internal/*`; executors have no DB secret.
- [ ] R2: public-facing objects only via short-lived signed URLs; hidden `inputs/` and `labels/` under separate keys; the worker container never gets R2 credentials or labels.
- [ ] Backup worker: Docker `--network none`, non-root, read-only root FS, memory/CPU limits, only submission + inputs mounted. **No Docker in the Studio → no backup grading.**
- [ ] Hidden test scores never returned before the policy allows (checked in the API, not the UI).
- [ ] Allowlist enforced at sign-in **and** in the API.

## 15. Milestones (solo, about 8 weeks + backup)

**M1, foundations (week 1)**
- [x] `scoring.py` + tests (rulebook examples 79.3651 / 74.0741)
- [x] `taskpkg.py`, `sandbox/harness.py`, `sandbox/outputs_io.py`, `verdicts.py` (first version)
- [ ] All-splits contract (`load_inputs`/`run` → `{split: outputs}`) + `entry` in `taskpkg.py` and `harness.py`
- [ ] Notebook entry in `harness.py` (cells → module, magics skipped)
- [ ] `local.py` + `test_verdicts.py` + `test_harness.py` (.py and .ipynb)
- [ ] `tasks/README.md` (spec), `tabular-demo` with `make_data.py`, baseline, reference, `check.py`
- [ ] `image.py` + generated `env/requirements-contest.txt`, `env/setup_lightning.sh`, `env/Dockerfile`
- *Exit:* `pytest` green; `python -m grader.local tasks/tabular-demo tasks/tabular-demo/reference.py` prints OK and a score per split.

**M2, grader on Modal (weeks 2–3)**
- [ ] `runner.py`: `run_submission` (one sandbox per submission), `score_submission`, Volumes, Crash retry
- [ ] `publish_task(task_dir)` (hidden → Volumes, public → HF, reference T4 time); `shapes-demo` GPU task with `entry: solution.ipynb`
- [ ] Adversarial suite in `tests/evil/` passes on Modal
- *Exit:* `modal run grader/runner.py::grade --task tabular-demo --solution …` returns the correct verdicts; publishing computes min/sc.

**M3, practice mode (weeks 4–5)**
- [ ] Neon schema + Alembic; FastAPI on Render (+ keep-alive ping); R2 storage; JWT auth; allowlist
- [ ] Dispatcher (Modal path) + `/internal/jobs/{id}/result`; `/internal/tick` (reaper)
- [ ] Upload, submissions, polling, task leaderboard, test visibility, quotas
- [ ] Kit endpoint + "Download kit" button; HF public repo per task
- [ ] Next.js: login, `/tasks`, `/tasks/[id]`, `/submissions/[id]`
- *Exit:* I practice end to end on both demo tasks: download kit → `check.py` locally → upload → verdict.

**M4, students join (week 6)**
- [ ] `icaic` CLI (`login`, `get`, `test`, `submit`, `status`) + personal tokens + `/settings/tokens`
- [ ] `icaic-contest` image on GHCR + RunPod template; `docs/students.md` (sections 4 + 8)
- [ ] Practice quotas + rolling mock reserve
- *Exit:* **invite the team**; 3 real users submit to both demo tasks from the CLI.

**M5, mock contests (week 7)**
- [ ] Contests, freeze, selections, finalization cron (stored test scores), normalized leaderboard, team mode, mock caps
- *Exit:* a 30-minute dry-run mock with 3 accounts matches a hand calculation.

**M6, coach tools and hardening (week 8)**
- [ ] Publish UI, rejudge, contests/teams/allowlist admin, usage page, stale-job reaper, `docs/coach.md`
- *Exit:* the coach publishes a new task alone, from package to live, in under an hour.

**M7, backup grader (when the cap is hit, or before Phase 1 mocks)**
- [ ] Verify in a Lightning Studio (all must pass, or no backup):
  - A: `docker --version && docker run --rm hello-world`
  - B: `docker run --rm --network none alpine sh -c "wget -T 3 https://google.com"` **must fail**
  - C: `nohup python -u long_task.py > out.log 2>&1 &`, close the browser, reconnect: still running, also when the work runs inside a Docker container
  - D: a file in `~` survives sleep + restart
  - E: the Render API can **start a sleeping Studio and run a command** with the Lightning SDK / API (time how long the wake takes)
  - F: time to pull `icaic-contest:cpu` on a fresh wake
- Already known (Lightning docs): Docker is installed; scripts keep running after the browser closes; activity resets the idle timer; free plan idle timeout is 10 min (longer / Always On is paid); Docker images are lost on sleep.
- [ ] `worker/worker.py`: claim (SKIP LOCKED) → heartbeat → R2 download/cache → Docker run → score on host → post result; exits after ~5 min with an empty queue
- [ ] Wake-on-demand in the API (`dispatch.py` + `/internal/tick`): backup queue non-empty and Studio asleep → start it + run the worker
- [ ] `env/Dockerfile` CPU variant → GHCR `icaic-contest:cpu`
- [ ] Dispatcher cap + `spend_limit` → requeue; "graded on backup" label; GPU jobs wait unless `--gpu`
- *Exit:* with Modal disabled, a CPU submission goes queued → backup → verdict, identical to the Modal verdict for the same solution.

## 16. Verification
- `pytest grader/tests`: scoring (rulebook examples, ties, clamping, ranking); verdict classification; harness run locally on good, RE, PE, TLE and NaN solutions, as `.py` and as `.ipynb` (incl. magics skipped, traceback shows the cell).
- **Adversarial (on Modal):** read labels path → not found; `urllib` → no network; `while True` → TLE; 40 GB allocation → MLE; `import tensorflow` → PE; wrong shape → PE; NaN → 0 points; forged `result.json` claiming Crash → counted RE; pickle payload → rejected; stdout spam → no effect; `os.environ` → no secrets.
- **Publishing:** baseline normalizes to 0 and reference to 100 (clamped) on validation; hidden files absent from the HF repo and the kit.
- **Local = graded = backup:** the same solution gives the same verdict in `check.py`, on Modal and on the Lightning worker.
- **Failover:** set the dispatcher cap to $0 → new jobs go to the worker; kill the worker mid-run → reaper requeues; the evil suite passes on the worker too (no network, no labels, no token).
- **End to end:** 3 accounts (two individuals, one team), uploads (web + CLI), queued → verdict, mock with freeze and finals, leaderboard vs hand calculation, Modal dashboard vs `gpu_usage`.

## 17. Risks and open questions
- **Coach bandwidth:** tasks are the real bottleneck. Mitigation: the two demo tasks double as templates, `docs/coach.md`, and the publish check catches mistakes.
- **Version drift:** contest package versions (torch 2.14, …) must exist on PyPI for Python 3.13; check when building `image.py`.
- **Modal T4 availability** during mocks: GPU scheduling timeouts map to Crash and are retried; the fallback is to rerun after the contest.
- **Budget overrun:** hard cap at $30; quotas; rolling mock reserve; the site and CPU grading survive via Render + the Lightning backup.
- **Render free tier:** sleeps after 15 min (the keep-alive ping prevents it), 512 MB RAM (the API only checks, stores and dispatches). If the ping fails, the first request takes about a minute.
- **Lightning backup:** Docker is installed (docs), but `--network none` and starting a Studio remotely are unverified (M7 tests B and E). Backup verdicts arrive a few minutes late (Studio wake + image pull). Hidden labels sit on my Lightning disk (my account only, outside the container).
- **Timing mismatch** for students testing on RunPod (RTX 2000 Ada is faster than a T4): task pages show both reference times; prevalidation is the real check.
- **Lightning credits:** renewal unknown (trackers conflict); the plan doesn't depend on Lightning.
- **Large public datasets:** served by HF, not my API; check HF repo size limits per task.
- **Kaggle/Colab terms:** used only for each student's own development, never as a grading backend.
