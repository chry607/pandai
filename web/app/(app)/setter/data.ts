import "server-only";
import { pool } from "@/lib/db";
import type { Spec, Split } from "@/lib/play";
import type { Difficulty } from "@/lib/syllabus";
import type { User } from "@/lib/user";

export type BySplit = Partial<Record<Split, number>>;

export type Problem = {
  id: string;
  title: string;
  /** The current one. None: the problem was deleted. */
  version: string | null;
  versions: number;
  hf_repo: string | null;
  spec: Spec | null;
  min_by_split: BySplit | null;
  sc_by_split: BySplit | null;
  reference_wall_s: number | null;
  published_at: Date | null;
  published_by: string | null;
  /** For a deleted one: since when, and in how many days it is gone for good. */
  deleted_at: Date | null;
  days_left: number | null;
  open_at: Date | null;
  /** Students have practised on it, so no contest can use it (schema.sql, contest_tasks_fresh). */
  practised: boolean;
  /** A contest with it that has not ended. */
  contest: string | null;
  /** Slugs of the syllabus (lib/syllabus.ts). */
  topics: string[];
  difficulty: Difficulty | null;
};

// api/publish.py EXPIRED: a problem without a current version was deleted at updated_at, and 30 days later
// it is gone. Results may keep its row for longer, but nobody gets to see that.
const PROBLEM = `select t.id, t.title, v.version, v.hf_repo, v.spec, v.min_by_split, v.sc_by_split,
    v.reference_wall_s, v.published_at, u.name as published_by, t.open_at, t.topics, t.difficulty,
    case when v.id is null then t.updated_at end as deleted_at,
    case when v.id is null then ceil(extract(epoch from t.updated_at + interval '30 days' - now()) / 86400)::int end as days_left,
    (select count(*)::int from task_versions x where x.task_id = t.id) as versions,
    exists (select 1 from task_versions x where x.task_id = t.id and x.practice_opened_at is not null) as practised,
    (select c.title from contests c join contest_tasks ct on ct.contest_id = c.id
       join task_versions x on x.id = ct.task_version_id
      where x.task_id = t.id and c.end_at > now() order by c.start_at limit 1) as contest
  from tasks t left join task_versions v on v.id = t.current_version_id left join users u on u.id = v.published_by
  where (v.id is not null or t.updated_at > now() - interval '30 days')`;

/** Every problem, deleted ones last: problem setters work on the set together. */
export async function problems() {
  const { rows } = await pool.query<Problem>(
    `${PROBLEM} order by v.published_at desc nulls last, t.updated_at desc, t.id`,
  );
  return rows;
}

export async function problem(id: string) {
  const { rows } = await pool.query<Problem>(`${PROBLEM} and t.id = $1`, [id]);
  return rows[0];
}

/** Whether a contest may use it. The database has the last word. */
export const isFresh = (p: Problem) => !p.practised;

/** Who downloaded a problem's hidden inputs, last time first. */
export async function downloads(taskId: string) {
  const { rows } = await pool.query<{
    who: string;
    version: string;
    times: number;
    last_at: Date;
  }>(
    `select coalesce(u.name, u.display_name) as who, v.version, count(*)::int as times, max(d.at) as last_at
       from input_downloads d join task_versions v on v.id = d.task_version_id join users u on u.id = d.user_id
      where v.task_id = $1 group by u.id, v.id order by last_at desc limit 200`,
    [taskId],
  );
  return rows;
}

export async function versions(taskId: string) {
  const { rows } = await pool.query<{
    id: string;
    version: string;
    hf_revision: string;
    min_by_split: BySplit;
    sc_by_split: BySplit;
    reference_wall_s: number | null;
    published_at: Date;
    published_by: string | null;
    current: boolean;
  }>(
    `select v.id::text, v.version, v.hf_revision, v.min_by_split, v.sc_by_split, v.reference_wall_s,
            v.published_at, u.name as published_by, t.current_version_id = v.id as current
       from task_versions v join tasks t on t.id = v.task_id left join users u on u.id = v.published_by
      where v.task_id = $1 order by v.published_at desc`,
    [taskId],
  );
  return rows;
}

export type JobStatus =
  "uploading" | "running" | "published" | "rejected" | "failed";
export type Job = {
  id: string;
  status: JobStatus;
  size_bytes: number;
  created_at: Date;
  finished_at: Date | null;
  task: string | null;
  error: string | null;
  by: string | null;
};

/** A setter's own uploads; an admin sees everyone's. */
export async function jobs(me: User, limit: number) {
  const { rows } = await pool.query<Job>(
    `select j.id::text, j.status, j.size_bytes, j.created_at, j.finished_at,
            j.result->>'task' as task, j.error, u.name as by
       from publish_jobs j left join users u on u.id = j.user_id
      where ($1 or j.user_id = $2)
        -- an upload that never finished is only worth showing while it may still be going
        and not (j.status = 'uploading' and j.created_at < now() - interval '1 hour')
      order by j.created_at desc limit $3`,
    [me.isAdmin, me.id, limit],
  );
  return rows;
}

export type Run = {
  verdict?: string;
  error?: string | null;
  traceback?: string | null;
};
/** What publish_task returned (grader/runner.py). */
export type PublishResult = {
  ok?: boolean;
  task?: string;
  version?: string;
  hf_repo?: string;
  problems?: string[];
  runs?: Record<string, Run>;
  min_by_split?: BySplit;
  sc_by_split?: BySplit;
  min?: BySplit;
  sc?: BySplit;
  reference_wall_s?: number;
};

export async function job(me: User, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return undefined;
  const { rows } = await pool.query<Job & { result: PublishResult | null }>(
    `select j.id::text, j.status, j.size_bytes, j.created_at, j.finished_at,
            j.result->>'task' as task, j.error, u.name as by, j.result
       from publish_jobs j left join users u on u.id = j.user_id
      where j.id = $1 and ($2 or j.user_id = $3)`,
    [id, me.isAdmin, me.id],
  );
  return rows[0];
}
