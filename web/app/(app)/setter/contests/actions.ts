"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { callApi } from "@/lib/api";
import { pool } from "@/lib/db";
import { TZ } from "@/lib/format";
import { requireSetter } from "@/lib/setter";
import type { Done } from "../../actions";
import { MAX_PROBLEMS, TEAM_SIZE } from "./rules";

const MAX_MINUTES = 7 * 24 * 60;

/** A refusal for the person at the form; ends the transaction. */
class Refusal extends Error {}

function whole(v: FormDataEntryValue | null) {
  const s = String(v ?? "").trim();
  return s === "" ? 0 : /^\d{1,6}$/.test(s) ? Number(s) : NaN;
}

type NewTeam = { name: string; members: string[] };

function parseTeams(v: FormDataEntryValue | null): NewTeam[] {
  let list: unknown;
  try {
    list = JSON.parse(String(v ?? "[]"));
  } catch {
    list = null;
  }
  if (!Array.isArray(list) || list.length > 100)
    throw new Refusal("The teams could not be read. Reload the page.");
  const teams = list.map((t): NewTeam => {
    const name = String(t?.name ?? "")
      .trim()
      .replace(/\s+/g, " ");
    const members = Array.isArray(t?.members)
      ? t.members.map(String).filter((m: string) => /^\d{1,15}$/.test(m))
      : [];
    if (!name || name.length > 60)
      throw new Refusal("Give every team a name (up to 60 characters).");
    if (new Set(members).size !== TEAM_SIZE || members.length !== TEAM_SIZE)
      throw new Refusal(`${name} needs exactly ${TEAM_SIZE} people.`);
    return { name, members };
  });
  if (new Set(teams.map((t) => t.name.toLowerCase())).size !== teams.length)
    throw new Refusal("Two teams have the same name.");
  const everyone = teams.flatMap((t) => t.members);
  if (new Set(everyone).size !== everyone.length)
    throw new Refusal("Somebody is on two teams.");
  return teams;
}

/** How long it lasts, when the board freezes, and how many submissions a problem allows. */
function parseLimits(form: FormData) {
  const length = whole(form.get("hours")) * 60 + whole(form.get("minutes"));
  const freeze = whole(form.get("freeze"));
  const caps = [whole(form.get("cap_cpu")), whole(form.get("cap_gpu"))];
  if (!(length >= 5 && length <= MAX_MINUTES))
    throw new Refusal("The contest must last between 5 minutes and 7 days.");
  if (!(freeze < length))
    throw new Refusal(
      "Freeze the leaderboard for less than the whole contest, or leave it empty.",
    );
  if (!caps.every((n) => n >= 1 && n <= 100))
    throw new Refusal("Allow between 1 and 100 submissions per problem.");
  return [length, freeze, ...caps];
}

/**
 * Creates a contest, or changes one. Before the start everything can change, and each save pins
 * the problems to their current version. While it runs: the title, note, length, freeze and
 * submission limits. Afterwards: the title and note.
 */
export async function saveContest(form: FormData): Promise<Done> {
  const me = await requireSetter();
  let id = String(form.get("id") ?? "");
  const created = !id;
  const title = String(form.get("title") ?? "").trim();
  const description = String(form.get("description") ?? "").trim() || null;

  const client = await pool.connect();
  try {
    if (id && !/^\d{1,15}$/.test(id)) throw new Refusal("No such contest.");
    if (!title || title.length > 200)
      throw new Refusal("Give the contest a title (up to 200 characters).");
    if ((description?.length ?? 0) > 5000)
      throw new Refusal("Keep the note under 5,000 characters.");

    await client.query("begin");
    let started = false;
    let ended = false;
    if (id) {
      const { rows } = await client.query<{ started: boolean; ended: boolean }>(
        "select start_at <= now() as started, end_at <= now() as ended from contests where id = $1 for update",
        [id],
      );
      if (!rows[0]) throw new Refusal("This contest no longer exists.");
      ({ started, ended } = rows[0]);
    }
    if (ended)
      await client.query(
        "update contests set title = $2, description = $3 where id = $1",
        [id, title, description],
      );
    else if (started) {
      const { rows } = await client.query<{ late: boolean }>(
        `update contests set title = $2, description = $3, cap_cpu = $6, cap_gpu = $7,
                end_at = start_at + make_interval(mins => $4),
                freeze_at = case when $5 > 0 then start_at + make_interval(mins => $4 - $5) end
          where id = $1 returning end_at <= now() as late`,
        [id, title, description, ...parseLimits(form)],
      );
      if (rows[0].late)
        throw new Refusal("That length would end the contest in the past.");
    } else {
      const start = String(form.get("start") ?? "");
      const kind = form.get("kind") === "team" ? "team" : "individual";
      const problems = form.getAll("problem").map(String);
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(start))
        throw new Refusal("Choose the start date and time.");
      if (problems.length === 0)
        throw new Refusal("Choose at least one problem.");
      if (problems.length > MAX_PROBLEMS)
        throw new Refusal(
          `A contest can have at most ${MAX_PROBLEMS} problems.`,
        );
      const rated = kind === "individual" && form.get("rated") === "on";
      const values = [
        title,
        description,
        ...parseLimits(form),
        start,
        kind,
        rated,
      ];
      // The start as typed, in the platform's time zone; the end and the freeze follow from it.
      const starts = `($7::timestamp at time zone '${TZ}')`;
      const ends = `${starts} + make_interval(mins => $3)`;
      const freezes = `case when $4 > 0 then ${starts} + make_interval(mins => $3 - $4) end`;
      const { rows } = await client.query<{ id: string; late: boolean }>(
        id
          ? `update contests set title = $1, description = $2, cap_cpu = $5, cap_gpu = $6, kind = $8, rated = $9,
                    start_at = ${starts}, end_at = ${ends}, freeze_at = ${freezes}
              where id = $10 returning id::text, start_at + interval '1 minute' < now() as late`
          : `insert into contests (title, description, cap_cpu, cap_gpu, kind, rated, start_at, end_at, freeze_at, created_by)
             values ($1, $2, $5, $6, $8, $9, ${starts}, ${ends}, ${freezes}, $10)
             returning id::text, start_at + interval '1 minute' < now() as late`,
        [...values, id || me.id],
      );
      if (rows[0].late)
        throw new Refusal("Choose a start time that hasn’t passed.");
      id = rows[0].id;
      await saveProblems(client, id, problems);
      await saveTeams(
        client,
        id,
        kind === "team" ? parseTeams(form.get("teams")) : [],
      );
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback");
    if (e instanceof Refusal) return { ok: false, error: e.message };
    // contest_tasks_fresh (api/schema.sql): students have practised on it.
    const pg = e as { code?: string; message?: string };
    if (pg.code === "23514")
      return { ok: false, error: `This can’t be saved: ${pg.message}.` };
    throw e;
  } finally {
    client.release();
  }
  if (created) redirect(`/setter/contests/${id}`);
  refresh();
  return { ok: true };
}

/** Pins the problems, in order. Only new rows are inserted: each insert checks that nobody has practised on it. */
async function saveProblems(client: PoolClient, id: string, tasks: string[]) {
  const { rows } = await client.query<{ tv: string }>(
    `select t.current_version_id::text as tv from unnest($1::text[]) with ordinality as x(task, n)
       join tasks t on t.id = x.task where t.current_version_id is not null order by x.n for update of t`,
    [tasks],
  );
  if (rows.length !== tasks.length)
    throw new Refusal(
      "A chosen problem is no longer published. Reload the page.",
    );
  const versions = rows.map((r) => r.tv);
  await client.query(
    "delete from contest_tasks where contest_id = $1 and task_version_id <> all($2::bigint[])",
    [id, versions],
  );
  await client.query(
    `insert into contest_tasks (contest_id, task_version_id, position)
     select $1, x.tv, x.n - 1 from unnest($2::bigint[]) with ordinality as x(tv, n)
      where not exists (select 1 from contest_tasks c where c.contest_id = $1 and c.task_version_id = x.tv)`,
    [id, versions],
  );
  await client.query(
    `update contest_tasks c set position = x.n - 1 from unnest($2::bigint[]) with ordinality as x(tv, n)
      where c.contest_id = $1 and c.task_version_id = x.tv`,
    [id, versions],
  );
}

/** Before the start nothing refers to a team yet, so they are simply written again. */
async function saveTeams(client: PoolClient, id: string, teams: NewTeam[]) {
  // Registered people have no part in a team contest, and a team may have the same number.
  if (teams.length > 0)
    for (const table of ["contest_entries", "contest_disqualified"])
      await client.query(`delete from ${table} where contest_id = $1`, [id]);
  const members = teams.flatMap((t) => t.members);
  const { rows } = await client.query<{ n: number }>(
    "select count(*)::int as n from users where id = any($1::bigint[]) and allowlisted",
    [members],
  );
  if (rows[0].n !== members.length)
    throw new Refusal(
      "Somebody on a team can no longer sign in. Reload the page.",
    );
  await client.query("delete from contest_teams where contest_id = $1", [id]);
  for (const t of teams) {
    const { rows } = await client.query<{ id: string }>(
      "insert into contest_teams (contest_id, name) values ($1, $2) returning id",
      [id, t.name],
    );
    await client.query(
      `insert into contest_team_members (contest_id, team_id, user_id)
       select $1, $2, unnest($3::bigint[])`,
      [id, rows[0].id, t.members],
    );
  }
}

/** Only a contest nobody has submitted to can be deleted. */
export async function deleteContest(id: string): Promise<Done> {
  await requireSetter();
  if (!/^\d{1,15}$/.test(id)) return { ok: false, error: "No such contest." };
  const { rowCount } = await pool.query(
    `delete from contests where id = $1
        and not exists (select 1 from submissions where contest_id = $1)`,
    [id],
  );
  if (!rowCount)
    return {
      ok: false,
      error: "People have submitted to this contest, so it stays.",
    };
  redirect("/setter/contests");
}

const path = (what: string, contest: string, participant: string) =>
  `/admin/contests/${encodeURIComponent(contest)}/${what}/${encodeURIComponent(participant)}`;

/** In the ranking, or out of competition. The API works out the places and ratings again. */
export async function setOfficial(
  contest: string,
  participant: string,
  official: boolean,
): Promise<Done> {
  await requireSetter();
  const r = await callApi(path("official", contest, participant), {
    method: "PUT",
    body: { official },
  });
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

export async function disqualify(
  contest: string,
  participant: string,
  form: FormData,
): Promise<Done> {
  await requireSetter();
  const reason = String(form.get("reason") ?? "").trim();
  if (!reason || reason.length > 500)
    return { ok: false, error: "Say why, in up to 500 characters." };
  const r = await callApi(path("disqualified", contest, participant), {
    method: "PUT",
    body: { reason },
  });
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

export async function reinstate(
  contest: string,
  participant: string,
): Promise<Done> {
  await requireSetter();
  const r = await callApi(path("disqualified", contest, participant), {
    method: "DELETE",
  });
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}
