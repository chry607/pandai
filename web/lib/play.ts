import "server-only";
import { cacheLife } from "next/cache";
import { cache } from "react";
import { pool } from "@/lib/db";
import type { Difficulty } from "@/lib/syllabus";
import type { User } from "@/lib/user";

/* What the arena shows: problems, contests, submissions. Read straight from the database, because
   the API sleeps on its free plan. Two rules live in the API too and must stay the same here:
   redact() (api/submissions.py) and points() (api/scoring.py). The reference solution's score
   (sc_by_split) never leaves this file, except through points. */

export const SPLITS = ["prevalidation", "validation", "test"] as const;
export type Split = (typeof SPLITS)[number];

export type Spec = {
  metric: string;
  direction: "higher" | "lower";
  time_limit_s: number;
  size_limit_mb: number;
  gpu: boolean;
  /** Its hidden data is the answer: only the judge has it, so practice is scored on the public data. */
  interactive?: boolean;
  test_visibility: "hidden" | "after_submission" | "after_date";
  entry: string;
};

/** 0 at the baseline; 100 at the reference mark or the best run, whichever is better. */
function points(
  raw: number | null,
  min: number,
  sc: number,
  best: number | null,
  direction: Spec["direction"],
) {
  if (raw === null) return null;
  const reference = min + 0.9 * (sc - min);
  const better = direction === "higher" ? Math.max : Math.min;
  const top = best === null ? reference : better(best, reference);
  if (top === min) return 0;
  return Math.min(100, Math.max(0, (100 * (raw - min)) / (top - min)));
}

// ── problems ───────────────────────────────────────────────────────────────────

/** open: students can practise it. contest: in one that has not ended. held: setters only. */
export type ProblemState = "open" | "contest" | "held";

export type Problem = {
  id: string;
  title: string;
  version_id: string;
  version: string;
  hf_repo: string;
  hf_revision: string;
  kit_zip: boolean;
  spec: Spec;
  baseline: Partial<Record<Split, number>>;
  /** How long the reference solution took on the judge. */
  reference_s: number | null;
};

const PROBLEM = `t.id, t.title, v.id::text as version_id, v.version, v.hf_repo, v.hf_revision, v.kit_zip, v.spec,
  v.min_by_split as baseline, v.reference_wall_s as reference_s`;
const IN_CONTEST = `exists (select 1 from contest_tasks ct join task_versions cv on cv.id = ct.task_version_id
  join contests c on c.id = ct.contest_id where cv.task_id = t.id and c.end_at > now())`;
const STATE = `case when ${IN_CONTEST} then 'contest' when t.open_at is not null then 'open' else 'held' end as state`;
/** Students may see it: open for practice and in no contest that is still to end. */
export const OPEN_TASK = `(t.open_at is not null and not ${IN_CONTEST})`;
/** The better of two extremes, whichever way the metric goes. */
const best = (filter = "") =>
  `case when v.spec->>'direction' = 'higher' then max(raw) ${filter} else min(raw) ${filter} end`;
/** A submission's one score: on validation, or on the public dev split in an interactive problem. */
const SCORE = `coalesce(s.splits->'validation'->>'raw', s.splits->'dev'->>'raw')::float8`;
/** Whether a contest submission counts for the others: not out of competition, not disqualified. */
const OFFICIAL = `exists (select 1 from contest_official f where f.contest_id = s.contest_id
  and f.participant_id = coalesce(s.team_id, s.user_id))`;

export type Practice = Problem & {
  state: ProblemState;
  /** Slugs of the syllabus (lib/syllabus.ts). A hint, so a contest never shows them. */
  topics: string[];
  difficulty: Difficulty | null;
  /** On my list to come back to, and what I wrote down about it. */
  saved: boolean;
  note: string | null;
  /** I reached the reference mark, in practice or in a finished contest (view cleared). */
  cleared: boolean;
  cleared_by: number;
  /** My practice on the current version. */
  runs: number;
  best: number | null;
  points: number | null;
  /** People with a valid practice score. */
  people: number;
};

const PRACTICE = `select ${PROBLEM}, ${STATE}, p.runs, p.mine as best, p.top, p.people, t.topics, t.difficulty,
    coalesce(n.saved, false) as saved, n.note,
    exists (select 1 from cleared d where d.user_id = $1 and d.task_id = t.id) as cleared,
    (select count(*)::int from cleared d where d.task_id = t.id) as cleared_by,
    (v.min_by_split->>'validation')::float8 as mn, (v.sc_by_split->>'validation')::float8 as sc
  from tasks t join task_versions v on v.id = t.current_version_id
  left join problem_notes n on n.user_id = $1 and n.task_id = t.id
  cross join lateral (
    select count(*) filter (where user_id = $1)::int as runs, ${best("filter (where user_id = $1)")} as mine,
           ${best()} as top, count(distinct user_id) filter (where raw is not null)::int as people
      from (select s.user_id, ${SCORE} as raw from submissions s where s.task_version_id = v.id
              and s.contest_id is null and s.status = 'done' and s.counted) x) p`;

type PracticeRow = Practice & { top: number | null; mn: number; sc: number };
function practice({ top, mn, sc, ...p }: PracticeRow): Practice {
  // Points need the baseline's score on the same data, and nobody ran it on the public split.
  const raw = p.spec.interactive ? null : p.best;
  return { ...p, points: points(raw, mn, sc, top, p.spec.direction) };
}

/** Published problems; students see only those open for practice. */
export async function problems(me: User) {
  const { rows } = await pool.query<PracticeRow>(
    `select * from (${PRACTICE}) q where $2 or state = 'open' order by title`,
    [me.id, me.isSetter],
  );
  return rows.map(practice);
}

export async function problem(me: User, id: string) {
  const { rows } = await pool.query<PracticeRow>(
    `select * from (${PRACTICE}) q where id = $3 and ($2 or state = 'open')`,
    [me.id, me.isSetter, id],
  );
  return rows[0] && practice(rows[0]);
}

/** The statement in Markdown, at the exact version. */
export async function statement(p: Problem) {
  const { rows } = await pool.query<{ statement: string | null }>(
    "select statement from task_versions where id = $1",
    [p.version_id],
  );
  return rows[0]?.statement ?? fromHuggingFace(p.hf_repo, p.hf_revision);
}

/** For versions published before statements were stored. A revision never changes. */
async function fromHuggingFace(repo: string, revision: string) {
  "use cache";
  cacheLife("max");
  const res = await fetch(
    `https://huggingface.co/datasets/${repo}/resolve/${revision}/statement.md`,
  );
  return res.ok ? res.text() : null;
}

// ── contests ───────────────────────────────────────────────────────────────────

export type Contest = {
  id: string;
  title: string;
  description: string | null;
  kind: "individual" | "team";
  start_at: Date;
  end_at: Date;
  freeze_at: Date | null;
  finalized_at: Date | null;
  cap_cpu: number;
  cap_gpu: number;
  /** Its final standings move ratings (individual contests only). */
  rated: boolean;
  created_by: string | null;
  problems: number;
  /** In a team contest its teams; else who registered, and from the start on who submitted. */
  participants: number;
};

const CONTEST = `select c.id::text, c.title, c.description, c.kind, c.start_at, c.end_at, c.freeze_at, c.finalized_at,
    c.cap_cpu, c.cap_gpu, c.rated and c.kind = 'individual' as rated, u.name as created_by,
    (select count(*)::int from contest_tasks x where x.contest_id = c.id) as problems,
    case when c.kind = 'team' then (select count(*)::int from contest_teams x where x.contest_id = c.id)
         when c.start_at > now() then (select count(*)::int from contest_entries x where x.contest_id = c.id)
         else (select count(distinct s.user_id)::int from submissions s
                where s.contest_id = c.id and s.status <> 'uploading') end as participants
  from contests c left join users u on u.id = c.created_by`;

export async function contests() {
  const { rows } = await pool.query<Contest>(
    `${CONTEST} order by c.start_at desc`,
  );
  return rows;
}

export const contest = cache(async (id: string) => {
  if (!/^\d{1,15}$/.test(id)) return undefined;
  const { rows } = await pool.query<Contest>(`${CONTEST} where c.id = $1`, [
    id,
  ]);
  return rows[0];
});

/** The contest to keep in view on every page: the one that ends first, else the next to start. */
export const liveContest = cache(async () => {
  const { rows } = await pool.query<Contest>(
    `${CONTEST} where c.end_at > now() and c.start_at < now() + interval '7 days'
      order by c.start_at > now(), case when c.start_at > now() then c.start_at else c.end_at end limit 1`,
  );
  return rows[0];
});

export type Phase = "upcoming" | "running" | "ended" | "final";
export function phase(c: Contest, now = new Date()): Phase {
  if (c.finalized_at) return "final";
  if (now < c.start_at) return "upcoming";
  if (now < c.end_at) return "running";
  return "ended";
}
export const isFrozen = (c: Contest, now = new Date()) =>
  c.freeze_at !== null && c.freeze_at <= now && !c.finalized_at;

export type Entry = {
  /** The participant: a person's id, or their team's. Null: not on a team in a team contest. */
  who: number | null;
  team: string | null;
  members: string[];
  /** Why they were taken out of the ranking. */
  disqualified: string | null;
  /** False: out of competition (* on the leaderboard). Null: not registered. */
  official: boolean | null;
  /** They have submitted something, so only a setter can still change `official`. */
  fixed: boolean;
};

/** Who I am in this contest. */
export const entry = cache(async (me: User, c: Contest): Promise<Entry> => {
  const { rows } = await pool.query<{
    id: string;
    name: string;
    members: string[];
  }>(
    `select t.id::text, t.name, array_agg(u.display_name order by u.display_name) as members
       from contest_teams t join contest_team_members m on m.team_id = t.id join users u on u.id = m.user_id
      where t.contest_id = $1 and exists (select 1 from contest_team_members x
            where x.team_id = t.id and x.user_id = $2) group by t.id`,
    [c.id, me.id],
  );
  const team = c.kind === "team" ? rows[0] : undefined;
  const who = c.kind === "team" ? (team ? Number(team.id) : null) : me.id;
  const { rows: how } = await pool.query<
    Pick<Entry, "official" | "fixed" | "disqualified">
  >(
    `select d.reason as disqualified, e.official, exists (select 1 from submissions s where s.contest_id = $1
              and coalesce(s.team_id, s.user_id) = $2 and s.status <> 'uploading') as fixed
       from (select 1) x left join contest_disqualified d on d.contest_id = $1 and d.participant_id = $2
       left join contest_entries e on e.contest_id = $1 and e.participant_id = $2`,
    [c.id, who],
  );
  return {
    who,
    team: team?.name ?? null,
    members: team?.members ?? [],
    ...how[0],
  };
});

/** A virtual mock: a finished contest on my own clock. The practice runs I send while it lasts are
    ranked in it, up to the contest's submission limit. */
export type Replay = { started_at: Date; ends_at: Date };
export const isOn = (r: Replay | undefined, now = new Date()) =>
  r !== undefined && r.ends_at > now;
export const replay = cache(async (me: User, c: Contest) => {
  const { rows } = await pool.query<Replay>(
    `select r.started_at, r.started_at + (c.end_at - c.start_at) as ends_at
       from replays r join contests c on c.id = r.contest_id where r.contest_id = $1 and r.user_id = $2`,
    [c.id, me.id],
  );
  return rows[0] as Replay | undefined;
});
/** The contests I am doing as a virtual mock right now, the last one started first. */
export async function replaysOn(me: User) {
  const { rows } = await pool.query<Contest>(
    `select q.* from (${CONTEST}) q join replays r on r.contest_id = q.id::bigint
      where r.user_id = $1 and r.started_at + (q.end_at - q.start_at) > now() order by r.started_at desc`,
    [me.id],
  );
  return rows;
}
/** Of my practice runs, those sent in this virtual mock. */
export const sentIn = (
  r: Replay,
  problems: ContestProblem[],
  runs: Submission[],
) =>
  runs.filter(
    (s) =>
      s.received_at >= r.started_at &&
      s.received_at <= r.ends_at &&
      problems.some((p) => p.id === s.task_id),
  );
/** Its problems can be practised, as they were in the contest and with their test scores. */
export const canReplay = (c: Contest, problems: ContestProblem[]) =>
  phase(c) === "final" &&
  problems.length > 0 &&
  problems.every(
    (p) =>
      p.state === "open" && p.current && p.spec.test_visibility !== "hidden",
  );

export type ContestProblem = Problem & {
  letter: string;
  state: ProblemState;
  /** Still the version that practice uses. */
  current: boolean;
  cap: number;
  used: number;
  /** My best validation score so far, and its points among the scores I may see. */
  best: number | null;
  points: number | null;
};

/** The contest's problems, at the versions it pinned, with where I stand on each: in the contest, or in
    my virtual mock of it. */
export const contestProblems = cache(
  async (me: User, c: Contest, mock?: Replay): Promise<ContestProblem[]> => {
    const who = mock ? me.id : (await entry(me, c)).who;
    // The freeze hides later scores of others, also inside my points.
    const hideAfter = isFrozen(c) && !me.isSetter ? c.freeze_at : null;
    const { rows } = await pool.query<
      Problem &
        Pick<ContestProblem, "state" | "current" | "used" | "best"> & {
          top: number | null;
          mn: number;
          sc: number;
        }
    >(
      `select ${PROBLEM}, ${STATE}, t.current_version_id = v.id as current, p.used, p.mine as best, p.top,
            (v.min_by_split->>'validation')::float8 as mn, (v.sc_by_split->>'validation')::float8 as sc
       from contest_tasks ct join task_versions v on v.id = ct.task_version_id join tasks t on t.id = v.task_id
       cross join lateral (
         select count(*) filter (where who = $2)::int as used, ${best("filter (where who = $2)")} as mine,
                ${best("filter (where who = $2 or official and ($3::timestamptz is null or received_at < $3))")} as top
           from (select case when $4::timestamptz is null then coalesce(s.team_id, s.user_id) end as who, s.received_at,
                        ${OFFICIAL} as official, ${SCORE} as raw from submissions s
                  where s.contest_id = ct.contest_id and s.task_version_id = v.id and s.counted
                    and s.status <> 'uploading'
                 union all
                 select $2, m.received_at, false, m.raw
                   from (select s.received_at, ${SCORE} as raw, row_number() over (order by s.received_at) as n
                           from submissions s where s.contest_id is null and s.user_id = $2 and s.task_version_id = v.id
                            and s.counted and s.status <> 'uploading' and s.received_at between $4 and $5) m
                  where m.n <= case when (v.spec->>'gpu')::boolean then $6::int else $7::int end) x) p
      where ct.contest_id = $1 order by ct.position`,
      [
        c.id,
        who,
        hideAfter,
        mock?.started_at ?? null,
        mock?.ends_at ?? null,
        c.cap_gpu,
        c.cap_cpu,
      ],
    );
    return rows.map(({ top, mn, sc, ...p }, i) => ({
      ...p,
      letter: String.fromCharCode(65 + i),
      cap: p.spec.gpu ? c.cap_gpu : c.cap_cpu,
      // In a virtual mock an interactive problem is scored on the public data: no points for that.
      points:
        mock && p.spec.interactive
          ? null
          : points(p.best, mn, sc, top, p.spec.direction),
    }));
  },
);

export type Clarification = {
  id: string;
  task_id: string | null;
  task_title: string | null;
  who: string | null;
  mine: boolean;
  question: string | null;
  answer: string | null;
  public: boolean;
  asked_at: Date;
  answered_at: Date | null;
};

/** Announcements, public answers and my (team's) own questions. Setters see every question. */
export async function clarifications(me: User, contestId: string) {
  const { rows } = await pool.query<Clarification>(
    `select q.id::text, q.task_id, t.title as task_title, u.display_name as who,
            q.user_id = $2 as mine, q.question, q.answer, q.public, q.asked_at, q.answered_at
       from clarifications q join users u on u.id = q.user_id left join tasks t on t.id = q.task_id
      where q.contest_id = $1 and ($3 or q.public or q.user_id = $2 or exists (
              select 1 from contest_team_members a join contest_team_members b on b.team_id = a.team_id
               where a.contest_id = $1 and a.user_id = $2 and b.user_id = q.user_id))
      order by coalesce(q.answered_at, q.asked_at) desc`,
    [contestId, me.id, me.isSetter],
  );
  // Who asked a public question is nobody else's business.
  return rows.map((r) => (me.isSetter || r.mine ? r : { ...r, who: null }));
}

// ── submissions ────────────────────────────────────────────────────────────────

export type SplitResult = {
  verdict: string;
  raw: number | null;
  error: string | null;
};
export type Submission = {
  id: string;
  /** run: a file the judge ran. predictions: a practice run on the student's own machine. */
  kind: "run" | "predictions";
  user_id: string;
  who: string | null;
  /** Behind a handle; problem setters only. */
  real_name: string | null;
  team: string | null;
  task_id: string;
  task_title: string;
  version: string;
  contest_id: string | null;
  contest_title: string | null;
  contest_start: Date | null;
  filename: string;
  status: "queued" | "running" | "done";
  verdict: string | null;
  splits: Partial<Record<Split, SplitResult>>;
  score: number | null;
  error: string | null;
  traceback: string | null;
  wall_s: number | null;
  peak_mb: number | null;
  /** The time and memory are rounded up, as in the real contest. */
  rounded: boolean;
  /** False: the judge failed, not the code. */
  counted: boolean;
  received_at: Date;
  spec: Spec;
  baseline: Partial<Record<Split, number>>;
  test_shown: boolean;
  selected: boolean;
  auto_selected: boolean;
};

/** Scored by the student's own machine on the public data: practice on an interactive problem. */
export const scoredThere = (s: Submission) =>
  s.kind === "predictions" && s.spec.interactive === true;

const SUBMISSION = `select s.id::text, s.kind, s.user_id::text, u.display_name as who, case when u.handle is not null then u.name end as real_name, g.name as team,
    s.task_id, t.title as task_title, v.version, s.contest_id::text, c.title as contest_title,
    c.start_at as contest_start, s.filename, s.status, s.verdict, coalesce(s.splits, '{}') as splits,
    ${SCORE} as score, s.error, s.traceback, s.wall_s, s.peak_mb, false as rounded, s.counted, s.received_at, v.spec, v.min_by_split as baseline,
    case v.spec->>'test_visibility' when 'after_submission' then true when 'hidden' then false
      else exists (select 1 from contests f join contest_tasks ft on ft.contest_id = f.id
             join task_versions fv on fv.id = ft.task_version_id
             where fv.task_id = s.task_id and f.finalized_at is not null
               and (s.contest_id is null or f.id = s.contest_id)) end as test_shown,
    x.submission_id is not null as selected, coalesce(x.auto, false) as auto_selected
  from submissions s join users u on u.id = s.user_id join tasks t on t.id = s.task_id
  join task_versions v on v.id = s.task_version_id left join contests c on c.id = s.contest_id
  left join contest_teams g on g.id = s.team_id left join selections x on x.submission_id = s.id`;
/** Mine, or my team's. */
const MINE = (
  me: string,
) => `(s.user_id = ${me} or exists (select 1 from contest_team_members m
  where m.team_id = s.team_id and m.user_id = ${me}))`;

/**
 * Submissions, newest first, never the abandoned uploads. For setters: `all`, and `unsettled` for
 * what waits, runs, or failed because of the judge.
 */
export async function submissions(
  me: User,
  filter: {
    taskId?: string;
    contestId?: string | null;
    all?: boolean;
    unsettled?: boolean;
  } = {},
  limit = 200,
) {
  const { rows } = await pool.query<Submission>(
    `${SUBMISSION} where s.status <> 'uploading' and ($2 or ${MINE("$1")})
       and ($3::text is null or s.task_id = $3) and ($4::bigint is null or s.contest_id = $4)
       and (not $5 or s.contest_id is null) and (not $6 or s.status <> 'done' or s.verdict = 'Crash')
      order by s.received_at desc limit $7`,
    [
      me.id,
      Boolean(filter.all && me.isSetter),
      filter.taskId ?? null,
      filter.contestId ?? null,
      filter.contestId === null,
      filter.unsettled ?? false,
      limit,
    ],
  );
  return rows.map((s) => redact(me, s));
}

export async function submission(me: User, id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return undefined;
  const { rows } = await pool.query<Submission>(
    `${SUBMISSION} where s.id = $2 and s.status <> 'uploading' and ($3 or ${MINE("$1")})`,
    [me.id, id, me.isSetter],
  );
  return rows[0] && redact(me, rows[0]);
}

/** The points of one validation score, among the practice runs or the contest it belongs to. */
export async function pointsOf(me: User, s: Submission) {
  const raw = s.splits.validation?.raw ?? null;
  if (raw === null) return null;
  const { rows } = await pool.query<{ mn: number; sc: number; top: number }>(
    `select (v.min_by_split->>'validation')::float8 as mn, (v.sc_by_split->>'validation')::float8 as sc,
            (select ${best()} from (select ${SCORE} as raw from submissions s where s.task_version_id = v.id
                and s.status = 'done' and s.counted and s.contest_id is not distinct from o.contest_id
                and (o.contest_id is null or coalesce(s.team_id, s.user_id) = coalesce(o.team_id, o.user_id) or ${OFFICIAL}
                     and (c.freeze_at is null or c.finalized_at is not null or $2 or s.received_at < c.freeze_at))) x) as top
       from submissions o join task_versions v on v.id = o.task_version_id
       left join contests c on c.id = o.contest_id where o.id = $1`,
    [s.id, me.isSetter],
  );
  const { mn, sc, top } = rows[0];
  return points(raw, mn, sc, top, s.spec.direction);
}

/** Students: no hidden test scores, errors from prevalidation only, rounded time and memory. */
function redact(me: User, s: Submission): Submission {
  if (me.isSetter) return s;
  const splits: Submission["splits"] = {};
  for (const split of SPLITS) {
    const r = s.splits[split];
    if (r && (split !== "test" || s.test_shown))
      splits[split] = split === "prevalidation" ? r : { ...r, error: null };
  }
  const scored = Object.keys(splits).length > 0;
  const error = scored ? splits.prevalidation?.error : s.error;
  const rounded = s.kind === "run" && splits.validation !== undefined;
  const up = (v: number | null, step: number) =>
    v === null ? null : Math.ceil(v / step) * step;
  return {
    ...s,
    real_name: null,
    splits,
    error: error?.slice(0, 300) ?? null,
    traceback: s.traceback?.slice(-2500) ?? null,
    wall_s: rounded ? up(s.wall_s, 10) : s.wall_s,
    peak_mb: rounded ? up(s.peak_mb, 256) : s.peak_mb,
    rounded,
  };
}
