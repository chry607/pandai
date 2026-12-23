import "server-only";
import { cacheLife } from "next/cache";
import { NEON_PROJECT_ID } from "@/lib/admin";
import { pool } from "@/lib/db";
import { TZ } from "@/lib/format";

/** Why a sign-in failed, in words. */
export const REASON: Record<string, string> = {
  unknown_number: "Unknown student number",
  wrong_password: "Wrong password",
  disabled: "Account disabled",
  unavailable: "Sign-in service down",
};

// ── queries ────────────────────────────────────────────────────────────────────
async function rows<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}

/** One row per day for the last `days` days (oldest first), zero where nothing happened. */
export async function visitsPerDay(days: number) {
  return rows<{ day: string; views: number; visits: number }>(
    `select to_char(d, 'YYYY-MM-DD') as day,
            count(v.id)::int as views, count(distinct v.visitor)::int as visits
       from generate_series((now() at time zone $2)::date - ($1::int - 1), (now() at time zone $2)::date, '1 day') d
       left join page_views v on (v.at at time zone $2)::date = d
      group by d order by d`,
    [days, TZ],
  );
}

/** Totals for the last `days` days and the `days` before them. */
export async function visitTotals(days: number) {
  const [r] = await rows<{
    views: number;
    visits: number;
    prev_views: number;
    prev_visits: number;
  }>(
    `select count(*) filter (where at >= now() - make_interval(days => $1))::int as views,
            count(distinct visitor) filter (where at >= now() - make_interval(days => $1))::int as visits,
            count(*) filter (where at < now() - make_interval(days => $1))::int as prev_views,
            count(distinct visitor) filter (where at < now() - make_interval(days => $1))::int as prev_visits
       from page_views where at >= now() - make_interval(days => $1 * 2)`,
    [days],
  );
  return r;
}

export async function topBy(
  column: "path" | "referrer_host" | "country" | "device",
  days: number,
  limit = 8,
) {
  return rows<{ key: string; views: number; visits: number }>(
    `select ${column} as key, count(*)::int as views, count(distinct visitor)::int as visits
       from page_views where at >= now() - make_interval(days => $1) and ${column} is not null
      group by 1 order by views desc, key limit $2`,
    [days, limit],
  );
}

export async function signInSummary(days: number) {
  const [r] = await rows<{ ok: number; failed: number }>(
    `select count(*) filter (where ok)::int as ok, count(*) filter (where not ok)::int as failed
       from sign_in_attempts where at >= now() - make_interval(days => $1)`,
    [days],
  );
  return r;
}

export async function recentSignIns(limit: number) {
  return rows<{
    at: Date;
    student_number: string | null;
    ok: boolean;
    reason: string | null;
    name: string | null;
    role: string | null;
  }>(
    `select a.at, a.student_number, a.ok, a.reason, u.name, u.role
       from sign_in_attempts a left join users u on u.student_number = a.student_number
      order by a.at desc limit $1`,
    [limit],
  );
}

export type Account = {
  id: number;
  name: string | null;
  student_number: string | null;
  email: string;
  role: string;
  allowlisted: boolean;
  created_at: Date;
  auth_id: string | null;
  banned: boolean | null;
  last_sign_in: Date | null;
  failed_7d: number;
  must_set_password: boolean;
};

export async function accounts() {
  return rows<Account>(
    `select u.id, u.name, u.student_number, u.email, u.role, u.allowlisted, u.created_at, u.must_set_password,
            a.id::text as auth_id, a.banned,
            (select max(at) from sign_in_attempts s where s.student_number = u.student_number and s.ok) as last_sign_in,
            (select count(*)::int from sign_in_attempts s where s.student_number = u.student_number and not s.ok
               and s.at >= now() - interval '7 days') as failed_7d
       from users u left join neon_auth."user" a on a.email = u.email
      order by case u.role when 'admin' then 0 when 'coach' then 1 else 2 end, u.name nulls last, u.id`,
  );
}

// ── the judge ─────────────────────────────────────────────────────────────────
/** What the judge cost this month, as the API counts it for its guard (month_spend in
 *  api/dispatch.py): Modal's own total, plus an estimate of what was graded since that was copied. */
export async function judgeMonth() {
  const [r] = await rows<{
    metered: number | null;
    billed: number | null;
    since: number;
    synced_at: Date | null;
  }>(
    `with month as (select date_trunc('month', now() at time zone 'UTC') as utc)
     select b.metered_cost::float8 as metered, b.billed_cost::float8 as billed, b.synced_at,
            (select coalesce(sum(est_cost_usd), 0) from submissions
              where kind = 'run' and status in ('running', 'done')
                and received_at >= greatest(month.utc at time zone 'UTC', b.synced_at - interval '1 hour')) as since
       from month left join modal_billing b on b.cycle = month.utc::date`,
  );
  return {
    spent: (r.metered ?? 0) + r.since,
    billed: r.billed,
    syncedAt: r.synced_at,
  };
}

export async function judgePerDay(days: number) {
  return rows<{ day: string; cost: number }>(
    `select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(m.cost), 0)::float8 as cost
       from generate_series((now() at time zone $2)::date - ($1::int - 1), (now() at time zone $2)::date, '1 day') d
       left join modal_usage m on (m.interval_start at time zone $2)::date = d
      group by d order by d`,
    [days, TZ],
  );
}

export async function judgeByApp(days: number) {
  return rows<{
    app: string;
    environment: string | null;
    cost: number;
    hours: number;
    last_used: Date;
  }>(
    `select app, min(environment) as environment, sum(cost)::float8 as cost,
            count(distinct interval_start)::int as hours, max(interval_start) as last_used
       from modal_usage where interval_start >= now() - make_interval(days => $1)
      group by app order by sum(cost) desc, app`,
    [days],
  );
}

export async function judgeByResource(days: number) {
  return rows<{ resource: string; cost: number }>(
    `select r.key as resource, sum(r.value::numeric)::float8 as cost
       from modal_usage m, jsonb_each_text(m.cost_by_resource) r
      where m.interval_start >= now() - make_interval(days => $1)
      group by r.key order by 2 desc`,
    [days],
  );
}

/** What each contest cost to grade, from the run times. No contest: setters trying problems. */
export async function judgeByContest(limit: number) {
  return rows<{
    id: string | null;
    title: string | null;
    start_at: Date | null;
    runs: number;
    cost: number;
  }>(
    `select c.id::text, c.title, c.start_at, count(*)::int as runs, coalesce(sum(s.est_cost_usd), 0) as cost
       from submissions s left join contests c on c.id = s.contest_id
      where s.kind = 'run' and s.status in ('running', 'done')
      group by c.id order by max(s.received_at) desc limit $1`,
    [limit],
  );
}

/** Counts of what may need an admin. */
export async function attention() {
  const [r] = await rows<{
    failed_sign_ins: number;
    waiting: number;
    crashed: number;
    publish_failed: number;
    questions: number;
    contest: string | null;
  }>(
    `select (select count(*)::int from sign_in_attempts where not ok and at >= now() - interval '7 days') as failed_sign_ins,
            (select count(*)::int from submissions where status = 'queued') as waiting,
            (select count(*)::int from submissions where verdict = 'Crash' and finished_at >= now() - interval '7 days') as crashed,
            (select count(*)::int from publish_jobs where status = 'failed' and created_at >= now() - interval '7 days') as publish_failed,
            q.n as questions, q.contest
       from (select count(*)::int as n, min(q.contest_id)::text as contest from clarifications q
               join contests c on c.id = q.contest_id where q.answered_at is null and c.end_at > now()) q`,
  );
  return r;
}

// ── Database ───────────────────────────────────────────────────────────────────
export async function dbSize() {
  const [r] = await rows<{ size: string }>(
    "select pg_database_size(current_database()) as size",
  );
  return Number(r.size);
}

export async function tableSizes(limit: number) {
  return rows<{ name: string; bytes: string; live_rows: string }>(
    `select case when schemaname = 'public' then relname else schemaname || '.' || relname end as name,
            pg_total_relation_size(relid) as bytes, n_live_tup as live_rows
       from pg_stat_user_tables order by pg_total_relation_size(relid) desc, relname limit $1`,
    [limit],
  );
}

export async function dbActivity() {
  const [stats] = await rows<{
    commits: string;
    rollbacks: string;
    hit: string;
    read: string;
    deadlocks: string;
    inserted: string;
    updated: string;
    deleted: string;
    stats_reset: Date | null;
  }>(
    `select xact_commit as commits, xact_rollback as rollbacks, blks_hit as hit, blks_read as read,
            deadlocks, tup_inserted as inserted, tup_updated as updated, tup_deleted as deleted, stats_reset
       from pg_stat_database where datname = current_database()`,
  );
  const connections = await rows<{ state: string; n: number }>(
    `select coalesce(state, 'background') as state, count(*)::int as n
       from pg_stat_activity where datname = current_database() group by 1 order by 2 desc`,
  );
  const [{ version }] = await rows<{ version: string }>(
    "select current_setting('server_version') as version",
  );
  return { stats, connections, version: version.split(" ")[0] };
}

export type NeonUsage = {
  project: {
    compute_time_seconds: number;
    active_time_seconds: number;
    data_transfer_bytes: number;
    written_data_bytes: number;
    branch_logical_size_limit_bytes: number;
    consumption_period_start: string;
    consumption_period_end: string;
  };
  branches: {
    id: string;
    name: string;
    logical_size: number;
    compute_time_seconds: number;
    active_time_seconds: number;
    current_state: string;
    default: boolean;
  }[];
};

/** Neon's own usage numbers. Needs NEON_API_KEY; null without it or when the API fails. */
export async function neonUsage(): Promise<NeonUsage | null | "no-key"> {
  const key = process.env.NEON_API_KEY;
  if (!key) return "no-key";
  const get = async (path: string) => {
    const res = await fetch(
      `https://console.neon.tech/api/v2/projects/${NEON_PROJECT_ID}${path}`,
      {
        headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
        cache: "no-store",
      },
    );
    if (!res.ok) throw new Error(`Neon API ${path || "/"}: HTTP ${res.status}`);
    return res.json();
  };
  try {
    const [p, b] = await Promise.all([get(""), get("/branches")]);
    return { project: p.project, branches: b.branches };
  } catch (e) {
    console.error("neon usage", e);
    return null;
  }
}

/** Record today's database size (and Neon's numbers) so the size can be drawn over time. */
export async function snapshot(size: number, neon: NeonUsage | null) {
  await pool.query(
    `insert into db_snapshots (day, size_bytes, neon) values ((now() at time zone $1)::date, $2, $3)
     on conflict (day) do update set size_bytes = excluded.size_bytes,
         neon = coalesce(excluded.neon, db_snapshots.neon), taken_at = now()`,
    [TZ, size, neon ? JSON.stringify(neon.project) : null],
  );
}

export async function sizeHistory(days: number) {
  return rows<{ day: string; size: string | null }>(
    `select to_char(d, 'YYYY-MM-DD') as day, s.size_bytes as size
       from generate_series((now() at time zone $2)::date - ($1::int - 1), (now() at time zone $2)::date, '1 day') d
       left join db_snapshots s on s.day = d order by d`,
    [days, TZ],
  );
}

// ── storage ────────────────────────────────────────────────────────────────────
export const HF_ORG = "icaic-upd";
/** Cloudflare R2's free tier, per month. */
export const R2_FREE = {
  bytes: 10 * 1024 ** 3,
  classA: 1_000_000,
  classB: 10_000_000,
};

export type StorageArea = {
  source: "r2" | "volume";
  area: string;
  bytes: number;
  objects: number;
  synced_at: Date;
};
/** What the API's hourly sync last saw on R2 and the Modal Volumes. */
export async function storageAreas() {
  return rows<StorageArea>(
    `select source, area, bytes::float8 as bytes, objects, synced_at from storage_areas order by bytes desc`,
  );
}

/** R2 requests this month (UTC, as Cloudflare bills), or null when none are synced. */
export async function r2Requests() {
  const [r] = await rows<{
    a: number | null;
    b: number | null;
    synced_at: Date | null;
  }>(
    `select sum(class_a)::float8 as a, sum(class_b)::float8 as b, max(synced_at) as synced_at
       from r2_operations where day >= date_trunc('month', now() at time zone 'UTC')::date`,
  );
  return r.synced_at
    ? { classA: r.a ?? 0, classB: r.b ?? 0, syncedAt: r.synced_at }
    : null;
}

export async function taskVersions() {
  return rows<{
    task_id: string;
    version: string;
    hf_revision: string;
    published_at: Date;
    /** Its kit is public: until the problem opens or its contest starts, the repo is private. */
    kit_public: boolean;
  }>(
    `select v.task_id, v.version, v.hf_revision, v.published_at, t.kit_public_at is not null as kit_public
       from task_versions v join tasks t on t.id = v.task_id order by v.published_at desc`,
  );
}

export type HfRepo = {
  id: string;
  sha: string;
  lastModified: string;
  downloads: number;
  downloadsAllTime: number;
  mainSize: number;
  private: boolean;
};
/** The org's dataset repos from Hugging Face's public listing (no token), cached for an hour.
 *  Null when Hugging Face does not answer. */
export async function hfRepos(): Promise<HfRepo[] | null> {
  "use cache";
  cacheLife("hours");
  const fields = [
    "sha",
    "lastModified",
    "downloads",
    "downloadsAllTime",
    "mainSize",
    "private",
  ];
  const url = `https://huggingface.co/api/datasets?author=${HF_ORG}&limit=1000&${fields.map((f) => `expand[]=${f}`).join("&")}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    return res.ok ? ((await res.json()) as HfRepo[]) : null;
  } catch {
    return null;
  }
}
