import "server-only";
import { pool } from "@/lib/db";
import { TZ } from "@/lib/format";
import { OPEN_TASK } from "@/lib/play";
import { START, TITLES } from "@/lib/rating";
import type { Difficulty } from "@/lib/syllabus";

/* What somebody has done here. Everything on it is about finished contests and practice, so a
   profile never tells anything about a contest that still runs. */

export type Rated = {
  id: string;
  title: string;
  end_at: Date;
  place: number;
  /** How many were rated in it. */
  of: number;
  before: number;
  after: number;
};
/** Rated contests, oldest first. */
export async function ratedContests(user: number) {
  const { rows } = await pool.query<Rated>(
    `select c.id::text, c.title, c.end_at, r.place, r.before, r.after,
            (select count(*)::int from ratings x where x.contest_id = c.id) as of
       from ratings r join contests c on c.id = r.contest_id where r.user_id = $1 order by c.end_at, c.id`,
    [user],
  );
  return rows;
}

export type DayCount = { day: string; n: number };
/** Submissions for each day that had any, in Manila's days, oldest first. */
export async function activity(user: number) {
  const { rows } = await pool.query<DayCount>(
    `select to_char(s.received_at at time zone '${TZ}', 'YYYY-MM-DD') as day, count(*)::int as n
       from submissions s left join contests c on c.id = s.contest_id
      where s.user_id = $1 and s.status <> 'uploading' and (c.id is null or c.finalized_at is not null)
      group by 1 order by 1`,
    [user],
  );
  return rows;
}

export type ClearedTask = {
  id: string;
  title: string;
  difficulty: Difficulty | null;
  at: Date;
  /** Its page is there for everybody. */
  open: boolean;
};
export async function clearedProblems(user: number) {
  const { rows } = await pool.query<ClearedTask>(
    `select t.id, t.title, t.difficulty, d.at, ${OPEN_TASK} as open
       from cleared d join tasks t on t.id = d.task_id where d.user_id = $1 order by d.at`,
    [user],
  );
  return rows;
}

/** Today in Manila, as yyyy-mm-dd. */
export const today = () =>
  new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
export const dayAfter = (day: string, n = 1) =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

/** Days in a row with a submission: now (today may still come), at best, and when a week was full. */
export function streaks(days: DayCount[]) {
  let run = 0;
  let best = 0;
  let last = "";
  let week: string | undefined;
  for (const { day } of days) {
    run = last && dayAfter(last) === day ? run + 1 : 1;
    best = Math.max(best, run);
    if (run === 7) week ??= day;
    last = day;
  }
  const now = today();
  return {
    now: last === now || (last && dayAfter(last) === now) ? run : 0,
    best,
    week,
  };
}

/** What they reached, and when, latest first. */
export function milestones(
  contests: Rated[],
  days: DayCount[],
  cleared: ClearedTask[],
) {
  const won = contests.find((c) => c.place === 1 && c.of > 2);
  const podium = contests.find((c) => c.place <= 3 && c.of > 5);
  const all: [string, Date | undefined][] = [
    ["First submission", days[0] && new Date(days[0].day)],
    ["Seven days in a row", at(streaks(days).week)],
    ["First problem cleared", cleared[0]?.at],
    ["10 problems cleared", cleared[9]?.at],
    ["25 problems cleared", cleared[24]?.at],
    ["First rated contest", contests[0]?.end_at],
    ["Among the first three in a contest", podium?.end_at],
    ["Won a contest", won?.end_at],
    ...TITLES.filter((t) => t.from > START).map(
      (t): [string, Date | undefined] => [
        `Reached ${t.name}`,
        contests.find((c) => c.after >= t.from)?.end_at,
      ],
    ),
  ];
  return all
    .filter((m): m is [string, Date] => m[1] !== undefined)
    .sort((a, b) => b[1].getTime() - a[1].getTime());
}
const at = (day?: string) => (day ? new Date(day) : undefined);
