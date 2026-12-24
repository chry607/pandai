"use server";
import { redirect } from "next/navigation";
import { pool } from "@/lib/db";
import { TZ } from "@/lib/format";
import { requireSetter } from "@/lib/setter";
import type { Done } from "../actions";

/** Problem setters: a new plan, or a changed one. A day to be done by means its end, in Manila. */
export async function savePlan(form: FormData): Promise<Done> {
  const me = await requireSetter();
  const text = (name: string) => String(form.get(name) ?? "").trim();
  const [id, title, note, due] = ["id", "title", "description", "due"].map(
    text,
  );
  const tasks = [...new Set(form.getAll("problem").map(String))];
  if (!title || title.length > 200)
    return { ok: false, error: "Give it a title (up to 200 characters)." };
  if (note.length > 5000)
    return { ok: false, error: "Keep the text under 5,000 characters." };
  if (due && !/^\d{4}-\d\d-\d\d$/.test(due))
    return { ok: false, error: "That day could not be read." };
  if (tasks.length === 0 || tasks.length > 100)
    return { ok: false, error: "Tick between 1 and 100 problems." };
  const { rows } = await pool.query<{ id: string }>(
    // One statement, so a plan never loses its problems half-way.
    `with plan as (
       insert into plans (id, title, description, due_at, created_by)
       values (coalesce($1::bigint, nextval(pg_get_serial_sequence('plans', 'id'))), $2, $3,
               ($4::date + 1)::timestamp at time zone '${TZ}' - interval '1 second', $5)
       on conflict (id) do update set title = excluded.title, description = excluded.description, due_at = excluded.due_at
       returning id
     ), gone as (
       delete from plan_tasks where plan_id = (select id from plan) and task_id <> all($6::text[])
     ), kept as (
       insert into plan_tasks (plan_id, task_id, position)
       select plan.id, t.id, x.n from plan, unnest($6::text[]) with ordinality x(id, n) join tasks t on t.id = x.id
       on conflict (plan_id, task_id) do update set position = excluded.position
     )
     select id::text from plan`,
    [
      /^\d{1,15}$/.test(id) ? id : null,
      title,
      note || null,
      due || null,
      me.id,
      tasks,
    ],
  );
  redirect(`/plans/${rows[0].id}`);
}

export async function deletePlan(id: string): Promise<Done> {
  await requireSetter();
  await pool.query("delete from plans where id = $1", [id]);
  redirect("/plans");
}
