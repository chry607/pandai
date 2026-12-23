-- Applied by `python admin.py migrate`. Every statement is idempotent.

create table if not exists users (
    id          bigserial primary key,
    email       text not null unique,
    name        text,
    role        text not null check (role in ('student', 'coach', 'admin')),
    allowlisted boolean not null default true,
    created_at  timestamptz not null default now()
);

-- Students sign in to the website with their student number: exactly 9 digits, e.g. 202112345.
alter table users add column if not exists student_number text unique;
alter table users drop constraint if exists users_student_number_check;
alter table users add constraint users_student_number_check
    check (student_number ~ '^[0-9]{9}$');

-- Personal tokens for the icaic CLI. Only the sha256 is stored.
create table if not exists api_tokens (
    id           bigserial primary key,
    user_id      bigint not null references users(id),
    token_hash   text not null unique,
    name         text not null,
    created_at   timestamptz not null default now(),
    last_used_at timestamptz,
    revoked_at   timestamptz
);

create table if not exists tasks (
    id                 text primary key,
    title              text not null,
    current_version_id bigint,
    created_at         timestamptz not null default now(),
    updated_at         timestamptz not null default now()
);

create table if not exists task_versions (
    id               bigserial primary key,
    task_id          text not null references tasks(id),
    version          text not null,               -- content hash of the package (16 hex)
    hf_repo          text not null,
    hf_revision      text not null,
    spec             jsonb not null,
    min_by_split     jsonb not null,
    sc_by_split      jsonb not null,
    reference_wall_s double precision,
    published_by     bigint references users(id),
    published_at     timestamptz not null default now(),
    unique (task_id, version)
);

-- One coach upload: zip in private R2 → publish_task on Modal → task_versions.
create table if not exists publish_jobs (
    id            uuid primary key,
    user_id       bigint not null references users(id),
    r2_key        text not null,
    size_bytes    bigint not null,
    status        text not null check (status in ('uploading', 'running', 'published', 'rejected', 'failed')),
    modal_call_id text,
    result        jsonb,
    error         text,
    created_at    timestamptz not null default now(),
    finished_at   timestamptz
);

-- ── Admin dashboard ────────────────────────────────────────────────────────────

-- Website visits: one row per page view. No IP address is stored; `visitor` is a hash of
-- IP + browser + day, so the same person counts once a day and cannot be followed across days.
create table if not exists page_views (
    id            bigserial primary key,
    at            timestamptz not null default now(),
    path          text not null,
    referrer_host text,
    country       text,
    device        text not null check (device in ('desktop', 'mobile', 'tablet')),
    visitor       text not null
);
create index if not exists page_views_at on page_views (at);

-- Every sign-in attempt on the website, for the admin's security log.
create table if not exists sign_in_attempts (
    id             bigserial primary key,
    at             timestamptz not null default now(),
    student_number text,
    ok             boolean not null,
    reason         text   -- why it failed: unknown_number, wrong_password, disabled, unavailable
);
create index if not exists sign_in_attempts_at on sign_in_attempts (at);

-- Modal cost per app per hour, copied from Modal's billing report (`python admin.py sync-modal`,
-- and hourly by the API).
create table if not exists modal_usage (
    interval_start   timestamptz not null,
    object_id        text not null,
    app              text not null,
    environment      text,
    cost             numeric not null,
    cost_by_resource jsonb not null default '{}',
    primary key (interval_start, object_id)
);

-- Modal's own total for each billing month (includes what the hourly report rounds away).
create table if not exists modal_billing (
    cycle        date primary key,   -- first day of the month, UTC
    metered_cost numeric not null,
    billed_cost  numeric not null,
    breakdown    jsonb not null,
    synced_at    timestamptz not null default now()
);

-- One database snapshot per day, taken when the admin dashboard opens.
create table if not exists db_snapshots (
    day        date primary key,
    size_bytes bigint not null,
    neon       jsonb,                -- project consumption from the Neon API, when NEON_API_KEY is set
    taken_at   timestamptz not null default now()
);

-- Admin dashboard: storage. Written by the API's hourly sync (usage.sync_storage), which holds the
-- R2 keys and the Modal token; the website only reads these tables.
-- Latest size of each storage area. R2: the top-level prefix, or inputs/<task>/<version> for the
-- hidden inputs practice downloads. Volume: <volume name>/<task>/<version>.
create table if not exists storage_areas (
    source    text not null check (source in ('r2', 'volume')),
    area      text not null,
    bytes     bigint not null,
    objects   integer not null,
    synced_at timestamptz not null default now(),
    primary key (source, area)
);

-- R2 requests per day from Cloudflare's analytics (only with CLOUDFLARE_API_TOKEN).
-- Class A (writes, lists) and class B (reads) are what R2 bills on past the free tier.
create table if not exists r2_operations (
    day       date primary key,
    class_a   bigint not null,
    class_b   bigint not null,
    synced_at timestamptz not null default now()
);

-- An admin set this password (new account or reset), so the admin knows it: the user must choose
-- their own before using the site. The website sends them to /set-password until they do.
alter table users add column if not exists must_set_password boolean not null default false;

-- ── Submissions and mock contests ──────────────────────────────────────────────

-- A mock contest: problems pinned to the versions they had when added, a time window and an
-- optional freeze. Individual only for now (PLAN.md's team mode comes later).
create table if not exists contests (
    id           bigserial primary key,
    title        text not null,
    description  text,
    start_at     timestamptz not null,
    end_at       timestamptz not null,
    freeze_at    timestamptz,          -- the public leaderboard stops changing here
    finalized_at timestamptz,          -- final ranking on test scores is out
    created_by   bigint references users(id),
    created_at   timestamptz not null default now(),
    check (end_at > start_at),
    check (freeze_at is null or (freeze_at > start_at and freeze_at <= end_at))
);

create table if not exists contest_tasks (
    contest_id      bigint not null references contests(id) on delete cascade,
    task_version_id bigint not null references task_versions(id),
    position        int not null,
    primary key (contest_id, task_version_id)
);

-- One solution graded on every split. contest_id is null for practice.
create table if not exists submissions (
    id              uuid primary key,
    user_id         bigint not null references users(id),
    task_id         text not null references tasks(id),
    task_version_id bigint not null references task_versions(id),
    contest_id      bigint references contests(id),
    filename        text not null,     -- the task's entry: solution.py or solution.ipynb
    size_bytes      bigint not null,
    sha256          text not null,
    r2_key          text not null,
    status          text not null check (status in ('uploading', 'running', 'done')),
    verdict         text,              -- OK PE RE TLE MLE Crash
    splits          jsonb,             -- {split: {verdict, raw, error}}
    error           text,
    traceback       text,
    wall_s          double precision,
    peak_mb         double precision,
    counted         boolean not null default true,   -- a Crash (platform failure) is not counted
    modal_call_id   text,
    received_at     timestamptz not null default now(),
    finished_at     timestamptz
);
create index if not exists submissions_task on submissions (task_id, received_at desc);
create index if not exists submissions_contest on submissions (contest_id, received_at) where contest_id is not null;
create index if not exists submissions_user on submissions (user_id, received_at desc);

-- A participant's final picks for one contest problem (at most 2, checked by the API).
-- At finalization, missing picks are filled automatically (scoring.auto_select_finals).
create table if not exists selections (
    contest_id      bigint not null references contests(id) on delete cascade,
    user_id         bigint not null references users(id),
    task_version_id bigint not null references task_versions(id),
    submission_id   uuid not null references submissions(id),
    auto            boolean not null default false,
    primary key (contest_id, user_id, submission_id)
);

-- ── Practice, teams, budget (PLAN.md §2) ───────────────────────────────────────

-- A published problem is seen by problem setters only, until one of them opens it for practice or
-- a contest with it is finalized. Its kit on Hugging Face stays private until then, or until its
-- contest starts. Problems from before these columns were already public: they start out open.
alter table tasks add column if not exists open_at timestamptz default now();
alter table tasks alter column open_at drop default;
alter table tasks add column if not exists kit_public_at timestamptz default now();
alter table tasks alter column kit_public_at drop default;

-- The first time a student downloaded this version's hidden inputs. From then on no version of the
-- problem can be put in a contest.
alter table task_versions add column if not exists practice_opened_at timestamptz;
alter table task_versions add column if not exists kit_zip boolean not null default false;
-- Null for versions published before this column: the website reads those from Hugging Face.
alter table task_versions add column if not exists statement text;
-- Published before task.yaml had `interactive`; its hidden maps are the answer.
update task_versions set spec = spec || '{"interactive": true}'
    where task_id = 'lost-in-the-fog' and not spec ? 'interactive';

-- The core rule, kept here because the website writes contests and the API opens practice: a
-- problem students have practised on, or an interactive one, can't be put in a contest. The lock
-- makes this wait for a hidden-inputs download in progress, and the other way round (api/tasks.py).
create or replace function contest_task_is_fresh() returns trigger language plpgsql as $$
declare
    problem text;
begin
    select t.id into problem from tasks t join task_versions v on v.task_id = t.id
        where v.id = new.task_version_id for update of t;
    if exists (select 1 from task_versions where task_id = problem and practice_opened_at is not null) then
        raise exception 'students have practised on %, so it can''t be in a contest', problem
            using errcode = 'check_violation';
    end if;
    if exists (select 1 from task_versions where id = new.task_version_id and spec->>'interactive' = 'true') then
        raise exception '% is interactive, so it is for practice only', problem using errcode = 'check_violation';
    end if;
    return new;
end $$;
create or replace trigger contest_tasks_fresh before insert or update of task_version_id on contest_tasks
    for each row execute function contest_task_is_fresh();

-- Who downloaded hidden inputs, and when.
create table if not exists input_downloads (
    id              bigserial primary key,
    at              timestamptz not null default now(),
    user_id         bigint not null references users(id),
    task_version_id bigint not null references task_versions(id)
);
create index if not exists input_downloads_version on input_downloads (task_version_id, user_id);

-- Graded submissions allowed per participant and problem (api/quotas.py has the reasons).
-- Contests from before these columns keep the 30 they ran with.
alter table contests add column if not exists cap_cpu int not null default 30;
alter table contests add column if not exists cap_gpu int not null default 30;
alter table contests alter column cap_cpu set default 10;
alter table contests alter column cap_gpu set default 6;
alter table contests drop constraint if exists contests_cap_check;
alter table contests add constraint contests_cap_check check (cap_cpu between 1 and 100 and cap_gpu between 1 and 100);

-- In a team contest the participant is the team: one quota, one set of finals, one row on the
-- leaderboard. Teams belong to one contest, so a roster can't change under an old result.
alter table contests add column if not exists kind text not null default 'individual';
alter table contests drop constraint if exists contests_kind_check;
alter table contests add constraint contests_kind_check check (kind in ('individual', 'team'));
create table if not exists contest_teams (
    id         bigserial primary key,
    contest_id bigint not null references contests(id) on delete cascade,
    name       text not null,
    unique (contest_id, name),
    unique (contest_id, id)
);
create table if not exists contest_team_members (
    contest_id bigint not null,
    team_id    bigint not null,
    user_id    bigint not null references users(id),
    primary key (contest_id, user_id),            -- one team per person and contest
    foreign key (contest_id, team_id) references contest_teams (contest_id, id) on delete cascade
);

-- Left out of the ranking and of everyone else's points. Leaderboards are computed from stored
-- results each time, so adding or removing a row here is all it takes.
create table if not exists contest_disqualified (
    contest_id     bigint not null references contests(id) on delete cascade,
    participant_id bigint not null,               -- a user, or a team in a team contest
    reason         text not null,
    by_user        bigint references users(id),
    at             timestamptz not null default now(),
    primary key (contest_id, participant_id)
);

-- Questions during a contest, and announcements (no question). Private until a setter makes the
-- answer public.
create table if not exists clarifications (
    id          bigserial primary key,
    contest_id  bigint not null references contests(id) on delete cascade,
    task_id     text references tasks(id),        -- null: about the contest itself
    user_id     bigint not null references users(id),
    question    text,
    answer      text,
    public      boolean not null default false,
    asked_at    timestamptz not null default now(),
    answered_at timestamptz,
    answered_by bigint references users(id),
    check (question is not null or answer is not null)
);
create index if not exists clarifications_contest on clarifications (contest_id, asked_at);

-- A replay: a finished contest on one person's own clock. The practice runs they send while it lasts
-- are ranked among the final standings, for them only.
create table if not exists replays (
    contest_id bigint not null references contests(id) on delete cascade,
    user_id    bigint not null references users(id),
    started_at timestamptz not null default now(),
    primary key (contest_id, user_id)
);

-- run: a file graded in a sandbox. predictions: outputs of a practice run on the student's own
-- machine (wall_s and peak_mb are then what that machine reported).
alter table submissions add column if not exists kind text not null default 'run';
alter table submissions drop constraint if exists submissions_kind_check;
alter table submissions add constraint submissions_kind_check check (kind in ('run', 'predictions'));
alter table submissions add column if not exists team_id bigint references contest_teams(id);
-- queued: waiting for the judge, because this month's Modal budget is used up or Modal is down.
alter table submissions drop constraint if exists submissions_status_check;
alter table submissions add constraint submissions_status_check
    check (status in ('uploading', 'queued', 'running', 'done'));
alter table submissions add column if not exists retry_at timestamptz;
alter table submissions add column if not exists est_cost_usd double precision;
create index if not exists submissions_pending on submissions (status) where status in ('queued', 'running');
