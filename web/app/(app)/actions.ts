"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { callApi } from "@/lib/api";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { notify } from "@/lib/notifications";
import { canReplay, contest, contestProblems, entry, phase } from "@/lib/play";
import { requireSetter } from "@/lib/setter";
import { requireUser } from "@/lib/user";

export type Done = { ok: true } | { ok: false; error: string };

export async function signOut() {
  await auth.signOut();
  redirect("/");
}

export type NewSubmission =
  | { ok: true; id: string; url: string; headers: Record<string, string> }
  | { ok: false; error: string };

/** Step 1: the API checks the submission and returns a presigned URL for the file. */
export async function startSubmission(input: {
  taskId: string;
  contestId: string | null;
  filename: string;
  size: number;
  sha256: string;
}): Promise<NewSubmission> {
  await requireUser();
  const r = await callApi<{
    id: string;
    upload_url: string;
    headers: Record<string, string>;
  }>("/submissions", {
    method: "POST",
    body: {
      task_id: input.taskId,
      contest_id: input.contestId ? Number(input.contestId) : null,
      filename: input.filename,
      size_bytes: input.size,
      sha256: input.sha256,
    },
  });
  if (!r.ok) return r;
  const { id, upload_url: url, headers } = r.data;
  return { ok: true, id, url, headers };
}

/** Step 2, once the file is in storage: grade it. */
export async function finishSubmission(id: string): Promise<Done> {
  await requireUser();
  const r = await callApi(`/submissions/${encodeURIComponent(id)}/submit`, {
    method: "POST",
  });
  return r.ok ? { ok: true } : r;
}

/** A submission's state; asking makes the API record the result once the judge is done. */
export async function checkSubmission(id: string): Promise<string | null> {
  await requireUser();
  const r = await callApi<{ status: string }>(
    `/submissions/${encodeURIComponent(id)}`,
  );
  return r.ok ? r.data.status : null;
}

/** Problem setters: score the same file again, after a judge failure or a fixed problem. */
export async function rejudge(id: string): Promise<Done> {
  await requireSetter();
  const r = await callApi(
    `/admin/submissions/${encodeURIComponent(id)}/rejudge`,
    { method: "POST" },
  );
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

/** The (at most two) submissions to be scored on the hidden test split for one contest problem. */
export async function saveFinals(
  contestId: string,
  taskId: string,
  submissionIds: string[],
): Promise<Done> {
  await requireUser();
  const r = await callApi(
    `/contests/${encodeURIComponent(contestId)}/selections`,
    {
      method: "PUT",
      body: { task_id: taskId, submission_ids: submissionIds },
    },
  );
  if (!r.ok) return r;
  refresh();
  return { ok: true };
}

/** Starts a finished contest over on my own clock. */
export async function startReplay(contestId: string): Promise<Done> {
  const me = await requireUser();
  const c = await contest(contestId);
  if (!c || !canReplay(c, await contestProblems(me, c)))
    return {
      ok: false,
      error: "You can’t start a virtual mock of this contest now.",
    };
  await pool.query(
    `insert into replays (contest_id, user_id) values ($1, $2)
     on conflict (contest_id, user_id) do update set started_at = now()`,
    [c.id, me.id],
  );
  refresh();
  return { ok: true };
}

// ── questions during a contest ─────────────────────────────────────────────────

const text = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
/** The start of it, for a notification. */
const short = (s: string) => (s.length > 140 ? `${s.slice(0, 139)}…` : s);
const MAX_TEXT = 2000;
const MAX_OPEN = 5;

/** A problem of this contest, or null for the contest itself. */
async function about(contestId: string, form: FormData) {
  const task = text(form, "task");
  if (!task) return null;
  const { rows } = await pool.query<{ id: string }>(
    `select v.task_id as id from contest_tasks ct join task_versions v on v.id = ct.task_version_id
      where ct.contest_id = $1 and v.task_id = $2`,
    [contestId, task],
  );
  return rows[0]?.id ?? null;
}

export async function askQuestion(
  contestId: string,
  form: FormData,
): Promise<Done> {
  const me = await requireUser();
  const c = await contest(contestId);
  if (!c) return { ok: false, error: "No such contest." };
  if (phase(c) !== "running")
    return { ok: false, error: "Questions are open while the contest runs." };
  if ((await entry(me, c)).who === null)
    return { ok: false, error: "You are not on a team in this contest." };
  const question = text(form, "question");
  if (!question || question.length > MAX_TEXT)
    return { ok: false, error: `Write up to ${MAX_TEXT} characters.` };
  // One statement, so two tabs can't both send the last one allowed.
  const { rowCount } = await pool.query(
    `insert into clarifications (contest_id, task_id, user_id, question)
     select $1, $2, $3, $4 where (select count(*) from clarifications
       where contest_id = $1 and user_id = $3 and answered_at is null) < $5`,
    [c.id, await about(c.id, form), me.id, question, MAX_OPEN],
  );
  if (!rowCount)
    return {
      ok: false,
      error: `You have ${MAX_OPEN} questions waiting. Wait for an answer first.`,
    };
  refresh();
  return { ok: true };
}

export async function answerQuestion(
  id: string,
  form: FormData,
): Promise<Done> {
  const me = await requireSetter();
  const answer = text(form, "answer");
  if (!answer || answer.length > MAX_TEXT)
    return { ok: false, error: `Write up to ${MAX_TEXT} characters.` };
  // Whoever asked, and in a team contest their team.
  const { rows } = await pool.query<{
    contest: string;
    title: string;
    people: string[];
  }>(
    `update clarifications q set answer = $2, public = $3, answered_at = now(), answered_by = $4
       from contests c where q.id = $1 and c.id = q.contest_id
     returning c.id::text as contest, c.title, array(select q.user_id::text union select b.user_id::text
       from contest_team_members a join contest_team_members b on b.team_id = a.team_id
      where a.contest_id = c.id and a.user_id = q.user_id) as people`,
    [id, answer, form.get("public") === "on", me.id],
  );
  if (rows[0])
    await notify(
      rows[0].people,
      "answer",
      `answer:${id}`,
      `Your question in ${rows[0].title} was answered: ${short(answer)}`,
      `/contests/${rows[0].contest}/questions`,
    );
  refresh();
  return { ok: true };
}

export async function announce(
  contestId: string,
  form: FormData,
): Promise<Done> {
  const me = await requireSetter();
  const message = text(form, "message");
  if (!message || message.length > MAX_TEXT)
    return { ok: false, error: `Write up to ${MAX_TEXT} characters.` };
  const c = await contest(contestId);
  if (!c) return { ok: false, error: "No such contest." };
  const { rows } = await pool.query<{ id: string }>(
    `insert into clarifications (contest_id, task_id, user_id, answer, public, answered_at, answered_by)
     values ($1, $2, $3, $4, true, now(), $3) returning id::text`,
    [c.id, await about(c.id, form), me.id, message],
  );
  // It pops up for everybody else who may be working on it, registered or not.
  const { rows: people } = await pool.query<{ id: string }>(
    `select u.id::text from users u where u.id <> $3 and case when $2 then exists (
         select 1 from contest_team_members m where m.contest_id = $1 and m.user_id = u.id)
       else u.role = 'student' or exists (
         select 1 from contest_entries e where e.contest_id = $1 and e.participant_id = u.id) end`,
    [c.id, c.kind === "team", me.id],
  );
  await notify(
    people.map((p) => p.id),
    "announcement",
    `announcement:${rows[0].id}`,
    `${c.title}: ${message}`,
    `/contests/${c.id}/questions`,
  );
  refresh();
  return { ok: true };
}
