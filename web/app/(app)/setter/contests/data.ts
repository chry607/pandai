import "server-only";
import { pool } from "@/lib/db";
import type { Choice } from "@/components/pick-list";
import { TZ } from "@/lib/format";
import type { Contest } from "@/lib/play";
import type { ContestValues, Person } from "./form";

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
      rated: true,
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
    rated: c.rated || c.kind === "team", // what the form offers if it becomes individual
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
            not exists (select 1 from task_versions x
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
    `select id::text, display_name || case when handle is not null and name is not null then ' (' || name || ')' else '' end as name
       from users where role = 'student' and allowlisted order by lower(display_name)`,
  );
  return rows;
}

export type Participant = {
  id: string;
  name: string;
  /** Behind a handle. */
  real_name: string | null;
  members: string[] | null;
  sent: number;
  official: boolean;
  /** A problem setter, who is never in the ranking. */
  setter: boolean;
  /** Set when they are disqualified. */
  reason: string | null;
};

/** Teams, or everyone who registered or submitted. */
export async function participants(contestId: string) {
  const { rows } = await pool.query<Participant>(
    `select p.id::text, p.name, p.real_name, p.members, p.setter, coalesce(e.official, true) as official, d.reason,
            (select count(*)::int from submissions s where s.contest_id = $1
                and coalesce(s.team_id, s.user_id) = p.id and s.status <> 'uploading') as sent
       from (
       select g.id, g.name, null as real_name, false as setter,
              (select array_agg(u.display_name order by u.display_name) from contest_team_members m
                 join users u on u.id = m.user_id where m.team_id = g.id) as members
         from contest_teams g where g.contest_id = $1
       union all
       select u.id, u.display_name, case when u.handle is not null then u.name end, u.role <> 'student', null
         from contests c join contest_entries x on x.contest_id = c.id join users u on u.id = x.participant_id
        where c.id = $1 and c.kind = 'individual') p
       left join contest_entries e on e.contest_id = $1 and e.participant_id = p.id
       left join contest_disqualified d on d.contest_id = $1 and d.participant_id = p.id
      order by d.reason is not null, coalesce(e.official, true) desc, lower(p.name)`,
    [contestId],
  );
  return rows;
}
