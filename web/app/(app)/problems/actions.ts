"use server";
import { refresh } from "next/cache";
import { pool } from "@/lib/db";
import { problem } from "@/lib/play";
import { requireSetter } from "@/lib/setter";
import { DIFFICULTY, TOPICS } from "@/lib/syllabus";
import { requireUser } from "@/lib/user";
import type { Done } from "../actions";

/** Puts a problem on my list to come back to, or takes it off. */
export async function setSaved(taskId: string, on: boolean): Promise<Done> {
  const me = await requireUser();
  const p = await problem(me, taskId);
  if (!p) return { ok: false, error: "No such problem." };
  await pool.query(
    `insert into problem_notes (user_id, task_id, saved) values ($1, $2, $3)
     on conflict (user_id, task_id) do update set saved = excluded.saved`,
    [me.id, p.id, on],
  );
  refresh();
  return { ok: true };
}

export async function saveNote(taskId: string, form: FormData): Promise<Done> {
  const me = await requireUser();
  const p = await problem(me, taskId);
  if (!p) return { ok: false, error: "No such problem." };
  const note = String(form.get("note") ?? "").trim();
  if (note.length > 5000)
    return { ok: false, error: "Keep the note under 5,000 characters." };
  await pool.query(
    `insert into problem_notes (user_id, task_id, note) values ($1, $2, $3)
     on conflict (user_id, task_id) do update set note = excluded.note`,
    [me.id, p.id, note || null],
  );
  refresh();
  return { ok: true };
}

/** Problem setters: what a problem is about, and how hard it is. Makes no new version. */
export async function saveTags(taskId: string, form: FormData): Promise<Done> {
  await requireSetter();
  const topics = form
    .getAll("topic")
    .map(String)
    .filter((t) => TOPICS.has(t));
  const difficulty = String(form.get("difficulty") ?? "");
  await pool.query(
    "update tasks set topics = $2, difficulty = $3 where id = $1",
    [taskId, topics, Object.hasOwn(DIFFICULTY, difficulty) ? difficulty : null],
  );
  refresh();
  return { ok: true };
}
