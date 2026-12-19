import "server-only";
import { NEON_PROJECT_ID } from "@/lib/admin";
import { cacheLife } from "next/cache";
import { pool } from "@/lib/db";

// Days are counted in the team's own time zone.
export const TZ = "Asia/Manila";

// ── formatting ─────────────────────────────────────────────────────────────────
const int = new Intl.NumberFormat("en-PH");
export const fmtInt = (n: number) => int.format(Math.round(n));
export const fmtUsd = (n: number, digits = 2) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[u]}`;
}
const dayFmt = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
/** "Dec 19" for a yyyy-mm-dd day. */
export const fmtDay = (day: string) =>
  dayFmt.format(new Date(`${day}T00:00:00Z`));
const stampFmt = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: TZ,
});
export const fmtStamp = (d: Date) => stampFmt.format(d);
export function fmtAgo(d: Date | null) {
  if (!d) return null;
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return fmtStamp(d);
}
/** "1 visit", "3 visits". */
export const plural = (n: number, word: string) =>
  `${fmtInt(n)} ${word}${n === 1 ? "" : "s"}`;

export function fmtChange(now: number, before: number) {
  if (before === 0) return now === 0 ? null : `+${fmtInt(now)} (new)`;
  const pct = ((now - before) / before) * 100;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(0)}%`;
}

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

// ── Modal ──────────────────────────────────────────────────────────────────────
export async function modalMonth() {
  const [r] = await rows<{
    metered: string | null;
    billed: string | null;
    breakdown: Record<string, string> | null;
    synced_at: Date | null;
    hourly: string;
  }>(
    `select b.metered_cost as metered, b.billed_cost as billed, b.breakdown, b.synced_at,
            (select coalesce(sum(cost), 0) from modal_usage
              where interval_start >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') as hourly
       from (select 1) one
       left join modal_billing b on b.cycle = date_trunc('month', now() at time zone 'UTC')::date`,
  );
  // Modal's own monthly total when synced; otherwise the sum of the hourly rows.
  return {
    spent: Number(r.metered ?? r.hourly),
    billed: r.billed === null ? null : Number(r.billed),
    breakdown: r.breakdown ?? {},
    syncedAt: r.synced_at,
  };
}

export async function modalPerDay(days: number) {
  return rows<{ day: string; cost: string }>(
    `select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(m.cost), 0) as cost
       from generate_series((now() at time zone $2)::date - ($1::int - 1), (now() at time zone $2)::date, '1 day') d
       left join modal_usage m on (m.interval_start at time zone $2)::date = d
      group by d order by d`,
    [days, TZ],
  );
}

export async function modalByApp(days: number) {
  return rows<{
    app: string;
    environment: string | null;
    cost: string;
    hours: number;
    last_used: Date;
  }>(
    `select app, min(environment) as environment, sum(cost) as cost,
            count(distinct interval_start)::int as hours, max(interval_start) as last_used
       from modal_usage where interval_start >= now() - make_interval(days => $1)
      group by app order by sum(cost) desc, app`,
    [days],
  );
}

export async function modalByResource(days: number) {
  return rows<{ resource: string; cost: string }>(
    `select r.key as resource, sum(r.value::numeric) as cost
       from modal_usage m, jsonb_each_text(m.cost_by_resource) r
      where m.interval_start >= now() - make_interval(days => $1)
      group by r.key order by sum(r.value::numeric) desc`,
    [days],
  );
}

export async function publishJobs(limit: number) {
  return rows<{
    id: string;
    name: string | null;
    status: string;
    size_bytes: number;
    created_at: Date;
    finished_at: Date | null;
    task: string | null;
    error: string | null;
  }>(
    `select j.id::text, u.name, j.status, j.size_bytes, j.created_at, j.finished_at,
            j.result->>'task' as task, j.error
       from publish_jobs j left join users u on u.id = j.user_id
      order by j.created_at desc limit $1`,
    [limit],
  );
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
    hf_repo: string;
    hf_revision: string;
    published_at: Date;
  }>(
    `select task_id, version, hf_repo, hf_revision, published_at from task_versions order by published_at desc`,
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
