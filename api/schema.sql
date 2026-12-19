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
-- Latest size of each storage area. R2: the top-level prefix, or inputs|labels/<task>/<version>
-- for the hidden-data backup. Volume: <volume name>/<task>/<version>.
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
