"use server";
import { refresh } from "next/cache";
import { pool } from "@/lib/db";
import { contest } from "@/lib/play";
import { requireUser } from "@/lib/user";
import type { Done } from "../actions";

const CLOSED: Done = {
  ok: false,
  error: "This can’t change any more: the contest is over, or you submitted.",
};
/** Nothing sent yet, so how somebody takes part is still theirs to choose. */
const FREE = `not exists (select 1 from submissions s
  where s.contest_id = $1 and s.user_id = $2 and s.status <> 'uploading')`;

/** Signs me up, or changes how I take part. Problem setters are always out of competition. */
export async function register(id: string, official: boolean): Promise<Done> {
  const me = await requireUser();
  const c = await contest(id);
  if (!c) return CLOSED;
  const { rowCount } = await pool.query(
    `insert into contest_entries (contest_id, participant_id, official)
     select id, $2, $3 from contests where id = $1 and kind = 'individual' and end_at > now()
     on conflict (contest_id, participant_id) do update set official = excluded.official where ${FREE}`,
    [c.id, me.id, official && !me.isSetter],
  );
  refresh();
  return rowCount ? { ok: true } : CLOSED;
}

export async function withdraw(id: string): Promise<Done> {
  const me = await requireUser();
  const c = await contest(id);
  if (!c || c.kind === "team") return CLOSED;
  const { rowCount } = await pool.query(
    `delete from contest_entries where contest_id = $1 and participant_id = $2 and ${FREE}`,
    [c.id, me.id],
  );
  refresh();
  return rowCount ? { ok: true } : CLOSED;
}
