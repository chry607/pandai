import "server-only";
import { pool } from "@/lib/db";
import { TZ } from "@/lib/format";
import type { Contest } from "@/lib/play";
import type { Choice, ContestValues, Person } from "./form";

/** "2026-12-21T09:00" in the platform's time zone, as a datetime-local input wants it. */
const localInput = (d: Date) =>
  d
    .toLocaleString("sv-SE", { timeZone: TZ, hour12: false })
    .replace(" ", "T")
    .slice(0, 16);

export type Team = { id: string; name: string; members: string[] };

async function teams(contestId: string) {
  const { rows } = await pool.query<Team>(
    `select t.id::text, t.name, array_agg(m.user_id::text order by m.user_id) as members
       from contest_teams t join contest_team_members m on m.team_id = t.id
      where t.contest_id = $1 group by t.id order by t.id`,
    [contestId],
  );
  return rows;
}

/** The form's starting point: tomorrow at nine, or the contest as it is. */
export async function contestValues(
  c?: Contest,
  problems: string[] = [],
): Promise<ContestValues> {
  if (!c)
    return {
      title: "",
      description: "",
      start: `${localInput(new Date(Date.now() + 86_400_000)).slice(0, 10)}T09:00`,
      hours: 3,
      minutes: 0,
      freeze: 60,
      kind: "individual",
      capCpu: 10,
      capGpu: 6,
      problems,
      teams: [],
    };
  const length = Math.round(
    (c.end_at.getTime() - c.start_at.getTime()) / 60_000,
  );
  return {
    id: c.id,
    title: c.title,
    description: c.description ?? "",
    start: localInput(c.start_at),
    hours: Math.floor(length / 60),
    minutes: length % 60,
    freeze: c.freeze_at
      ? Math.round((c.end_at.getTime() - c.freeze_at.getTime()) / 60_000)
      : null,
    kind: c.kind,
    capCpu: c.cap_cpu,
    capGpu: c.cap_gpu,
    problems,
    teams: await teams(c.id),
  };
}

/**
 * The problems a contest may use: the ones it has, then those no student has practised on.
 * `left` counts the others.
 */
export async function choices(contestId: string | null) {
  const { rows } = await pool.query<{
    id: string;
    title: string;
    gpu: boolean;
    pinned: string | null;
    current: string;
    usable: boolean;
    other: string | null;
  }>(
    `select t.id, t.title, (v.spec->>'gpu')::boolean as gpu, v.version as current,
            (select x.version from contest_tasks ct join task_versions x on x.id = ct.task_version_id
              where ct.contest_id = $1 and x.task_id = t.id) as pinned,
            coalesce(v.spec->>'interactive', 'false') <> 'true' and not exists (select 1 from task_versions x
              where x.task_id = t.id and x.practice_opened_at is not null) as usable,
            (select c.title from contests c join contest_tasks ct on ct.contest_id = c.id
               join task_versions x on x.id = ct.task_version_id
              where x.task_id = t.id and c.end_at > now() and c.id is distinct from $1 limit 1) as other
       from tasks t join task_versions v on v.id = t.current_version_id order by t.title`,
    [contestId],
  );
  const list = rows
    .filter((r) => r.usable || r.pinned)
    .map((r): Choice => ({
      id: r.id,
      title: r.title,
      note: [
        r.gpu ? "GPU" : "CPU",
        r.pinned &&
          r.pinned !== r.current &&
          "a newer version is published, and saving switches to it",
        r.other && `also in ${r.other}`,
      ]
        .filter(Boolean)
        .join(", "),
    }));
  return { list, left: rows.length - list.length };
}

/** Everyone who can be on a team. */
export async function people(): Promise<Person[]> {
  const { rows } = await pool.query<Person>(
    `select id::text, coalesce(name, student_number) as name from users
      where role = 'student' and allowlisted order by 2`,
  );
  return rows;
}

export type Participant = {
  id: string;
  name: string;
  members: string[] | null;
  sent: number;
  /** Set when they are disqualified. */
  reason: string | null;
};

/** Teams, or everyone who submitted. */
export async function participants(contestId: string) {
  const { rows } = await pool.query<Participant>(
    `select p.id::text, p.name, p.members, p.sent, d.reason from (
       select g.id, g.name,
              (select array_agg(coalesce(u.name, u.student_number) order by u.name) from contest_team_members m
                 join users u on u.id = m.user_id where m.team_id = g.id) as members,
              (select count(*)::int from submissions s where s.team_id = g.id and s.status <> 'uploading') as sent
         from contest_teams g where g.contest_id = $1
       union all
       select u.id, coalesce(u.name, u.student_number), null, count(*)::int
         from submissions s join users u on u.id = s.user_id
        where s.contest_id = $1 and s.team_id is null and s.status <> 'uploading' group by u.id) p
       left join contest_disqualified d on d.contest_id = $1 and d.participant_id = p.id
      order by d.reason is not null, p.name`,
    [contestId],
  );
  return rows;
}
