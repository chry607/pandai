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
