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

-- Personal tokens for the pandai CLI. Only the sha256 is stored.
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
-- optional freeze. Teams are further down.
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

-- The first time a student practised on this version: downloaded its hidden inputs, or in an interactive
-- problem sent a result. From then on no version of the problem can be put in a contest.
alter table task_versions add column if not exists practice_opened_at timestamptz;
alter table task_versions add column if not exists kit_zip boolean not null default false;
-- Null for versions published before this column: the website reads those from Hugging Face.
alter table task_versions add column if not exists statement text;
-- Published before task.yaml had `interactive`; its hidden maps are the answer.
update task_versions set spec = spec || '{"interactive": true}'
    where task_id = 'lost-in-the-fog' and not spec ? 'interactive';

-- The core rule, kept here because the website writes contests and the API opens practice: a
-- problem students have practised on can't be put in a contest. The lock makes this wait for a
-- hidden-inputs download in progress, and the other way round (api/tasks.py).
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

-- A virtual mock: a finished contest on one person's own clock. The practice runs they send while it lasts
-- are ranked among the final standings, for them only.
create table if not exists replays (
    contest_id bigint not null references contests(id) on delete cascade,
    user_id    bigint not null references users(id),
    started_at timestamptz not null default now(),
    primary key (contest_id, user_id)
);

-- run: a file graded in a sandbox. predictions: a practice run on the student's own machine, whose
-- outputs the judge scores (wall_s and peak_mb are then what that machine reported, and in an
-- interactive problem the score too: splits.dev, on the public dev split).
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

-- ── Names, standings, forum, study (PLAN.md §7c) ───────────────────────────────

-- What somebody chose to be called. display_name is the one name everybody sees; it never falls back
-- to the student number, which is what they sign in with.
alter table users add column if not exists handle text;
alter table users drop constraint if exists users_handle_check;
alter table users add constraint users_handle_check check (handle ~ '^[A-Za-z][A-Za-z0-9_.-]{1,18}[A-Za-z0-9_]$');
create unique index if not exists users_handle on users (lower(handle));
alter table users add column if not exists display_name text
    generated always as (coalesce(handle, name, 'Student ' || id::text)) stored;
alter table users add column if not exists bio text;
alter table users add column if not exists link text;
-- theme, accent, motion, mute (kinds of notifications), real_name (web/lib/prefs.ts).
alter table users add column if not exists prefs jsonb not null default '{}';

create table if not exists avatars (
    user_id bigint primary key references users(id),
    type    text not null check (type in ('image/webp', 'image/png', 'image/jpeg')),
    bytes   bytea not null check (octet_length(bytes) <= 100000),
    at      timestamptz not null default now()
);

create table if not exists friends (
    user_id   bigint not null references users(id),
    friend_id bigint not null references users(id),
    at        timestamptz not null default now(),
    primary key (user_id, friend_id),
    check (user_id <> friend_id)
);

-- Who is in a contest, and how. Officially: they get a place and a rating, and their results count in
-- everybody's points. Out of competition (* on the leaderboard): scored and shown among the others,
-- without changing anything for them; problem setters always are. People register on the website, and
-- a first submission registers whoever didn't.
create table if not exists contest_entries (
    contest_id     bigint not null references contests(id) on delete cascade,
    participant_id bigint not null,               -- a user, or a team in a team contest
    official       boolean not null,
    at             timestamptz not null default now(),
    primary key (contest_id, participant_id)
);
create or replace function submission_enters_contest() returns trigger language plpgsql as $$
begin
    insert into contest_entries (contest_id, participant_id, official)
        select new.contest_id, coalesce(new.team_id, id), new.team_id is not null or role = 'student'
        from users where id = new.user_id
        on conflict do nothing;
    return new;
end $$;
create or replace trigger submissions_enter before insert on submissions
    for each row when (new.contest_id is not null) execute function submission_enters_contest();
insert into contest_entries (contest_id, participant_id, official, at)  -- submissions from before this table
    select s.contest_id, coalesce(s.team_id, s.user_id), bool_or(s.team_id is not null or u.role = 'student'),
           min(s.received_at)
    from submissions s join users u on u.id = s.user_id where s.contest_id is not null group by 1, 2
    on conflict do nothing;
-- Whose results make up the official places and points.
create or replace view contest_official as
    select contest_id, participant_id from contest_entries e where official and not exists (
        select 1 from contest_disqualified d
        where d.contest_id = e.contest_id and d.participant_id = e.participant_id);

-- Everybody's rating after each rated contest (api/ratings.py). Worked out again from the first
-- contest on whenever a result changes. Team contests are never rated.
alter table contests add column if not exists rated boolean not null default true;
create table if not exists ratings (
    contest_id bigint not null references contests(id) on delete cascade,
    user_id    bigint not null references users(id),
    place      int not null,
    before     int not null,
    after      int not null,
    primary key (contest_id, user_id)
);
create or replace view user_ratings as
    select distinct on (r.user_id) r.user_id, r.after as rating
    from ratings r join contests c on c.id = r.contest_id
    order by r.user_id, c.end_at desc, c.id desc;

create table if not exists notifications (
    id      bigserial primary key,
    user_id bigint not null references users(id),
    kind    text not null check (kind in ('announcement', 'contest', 'answer', 'reply', 'news')),
    key     text not null,                        -- what it is about: news about the same thing replaces it
    text    text not null,
    href    text not null,
    at      timestamptz not null default now(),
    read_at timestamptz,
    unique (user_id, key)
);
create index if not exists notifications_user on notifications (user_id, at desc);
-- The one way to notify, for the API and the website: leaves out what somebody muted.
create or replace function notify_people(p_people bigint[], p_kind text, p_key text, p_text text, p_href text)
returns void language sql as $$
    insert into notifications (user_id, kind, key, text, href)
        select id, p_kind, p_key, p_text, p_href from users
        where id = any(p_people) and allowlisted and not coalesce(prefs->'mute' ? p_kind, false)
    on conflict (user_id, key) do update
        set text = excluded.text, href = excluded.href, at = now(), read_at = null
        where notifications.text <> excluded.text
$$;

-- The forum. A thread has a title; a reply has a root. About a problem, a contest, or neither.
create table if not exists posts (
    id         bigserial primary key,
    root_id    bigint references posts(id) on delete cascade,
    user_id    bigint not null references users(id),
    kind       text not null default 'discussion'
               check (kind in ('discussion', 'announcement', 'editorial', 'solution')),
    title      text,
    body       text not null,
    task_id    text references tasks(id),
    contest_id bigint references contests(id) on delete set null,
    pinned     boolean not null default false,
    locked     boolean not null default false,
    created_at timestamptz not null default now(),
    edited_at  timestamptz,
    deleted_at timestamptz,
    check ((root_id is null) = (title is not null))
);
create index if not exists posts_root on posts (root_id, created_at);
create index if not exists posts_task on posts (task_id) where task_id is not null;
create table if not exists post_likes (
    post_id bigint not null references posts(id) on delete cascade,
    user_id bigint not null references users(id),
    primary key (post_id, user_id)
);

-- What a problem is about: topics of the syllabus (web/lib/syllabus.ts). Set on the website, so
-- changing them makes no new version.
alter table tasks add column if not exists topics text[] not null default '{}';
alter table tasks add column if not exists difficulty text check (difficulty in ('easy', 'medium', 'hard'));

-- Only for the person who wrote it.
create table if not exists problem_notes (
    user_id bigint not null references users(id),
    task_id text not null references tasks(id),
    saved   boolean not null default false,       -- on their list of problems to come back to
    note    text,
    primary key (user_id, task_id)
);

-- Problems to work through in order, put together by a setter.
create table if not exists plans (
    id          bigserial primary key,
    title       text not null,
    description text,
    due_at      timestamptz,
    created_by  bigint references users(id),
    created_at  timestamptz not null default now()
);
create table if not exists plan_tasks (
    plan_id  bigint not null references plans(id) on delete cascade,
    task_id  text not null references tasks(id),
    position int not null,
    primary key (plan_id, task_id)
);

-- Problems somebody has cleared: a validation score at the reference mark, 90% of the way from the
-- baseline to the reference solution (100 points, unless somebody did better still). In practice, or
-- in a contest that is final; a team's result clears it for everyone on the team.
create or replace view cleared as
    select w.user_id, v.task_id, min(s.received_at) as at
    from submissions s
    join task_versions v on v.id = s.task_version_id
    left join contests c on c.id = s.contest_id
    cross join lateral (
        select s.user_id where s.team_id is null
        union all select m.user_id from contest_team_members m where m.team_id = s.team_id) w
    cross join lateral (
        select (s.splits->'validation'->>'raw')::float8 as raw, (v.min_by_split->>'validation')::float8 as mn,
               (v.sc_by_split->>'validation')::float8 as sc) x
    where s.status = 'done' and s.counted and (s.contest_id is null or c.finalized_at is not null)
      and case when v.spec->>'direction' = 'higher' then x.raw >= x.mn + 0.9 * (x.sc - x.mn)
               else x.raw <= x.mn + 0.9 * (x.sc - x.mn) end
    group by 1, 2;
