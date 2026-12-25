import "server-only";
import { cache } from "react";
import { pool } from "@/lib/db";
import { PEOPLE, PERSON, type Person } from "@/lib/people";
import { type Practice, problems } from "@/lib/play";
import type { User } from "@/lib/user";

/* Study plans: problems in an order, with a day to be done by. */

export type Plan = {
  id: string;
  title: string;
  description: string | null;
  due_at: Date | null;
  /** In the plan's order; students get only those they can open. */
  problems: Practice[];
  done: number;
  /** Problems students can't open yet. */
  closed: number;
};

/** An interactive problem has no reference mark in practice: a score is enough. */
export const isDone = (p: Practice) =>
  p.cleared || (p.spec.interactive && p.best !== null);

/** What is due next comes first, plans whose day is over last. */
export const plans = cache(async (me: User) => {
  const [{ rows }, all] = await Promise.all([
    pool.query<
      Omit<Plan, "problems" | "done" | "closed"> & { tasks: string[] }
    >(
      `select p.id::text, p.title, p.description, p.due_at,
              array(select x.task_id from plan_tasks x join tasks t on t.id = x.task_id and t.current_version_id is not null
                     where x.plan_id = p.id order by x.position) as tasks
         from plans p order by coalesce(p.due_at < now(), false), p.due_at nulls last, p.id desc`,
    ),
    problems(me),
  ]);
  const byId = new Map(all.map((p) => [p.id, p]));
  return rows.map(({ tasks, ...p }): Plan => {
    const mine = tasks.flatMap((t) => byId.get(t) ?? []);
    return {
      ...p,
      problems: mine,
      done: mine.filter(isDone).length,
      closed: tasks.length - mine.filter((t) => t.state === "open").length,
    };
  });
});

export type Pace = Person & { done: number };
/** For problem setters: how many of a plan's problems each student has done. */
export async function pace(me: User, planId: string) {
  const { rows } = await pool.query<Pace>(
    `select ${PERSON}, count(d.task_id)::int as done
       from ${PEOPLE} left join (
         select user_id, task_id from cleared
         union
         select s.user_id, v.task_id from submissions s join task_versions v on v.id = s.task_version_id
          where s.contest_id is null and s.status = 'done' and s.splits->'dev'->>'raw' is not null
       ) d on d.user_id = u.id and d.task_id in (select x.task_id from plan_tasks x join tasks t on t.id = x.task_id
              where x.plan_id = $2 and t.current_version_id is not null)
      where u.role = 'student' and u.allowlisted group by u.id, r.rating, a.at order by done desc, name`,
    [me.id, planId],
  );
  return rows;
}
