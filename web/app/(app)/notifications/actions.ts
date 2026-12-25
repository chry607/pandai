"use server";
import { pool } from "@/lib/db";
import { requireUser } from "@/lib/user";

/** Marks some of my notifications as read. */
export async function markRead(ids: string[]) {
  const me = await requireUser();
  await pool.query(
    `update notifications set read_at = now()
      where user_id = $1 and read_at is null and id = any($2::bigint[])`,
    [me.id, ids.filter((i) => /^\d{1,15}$/.test(i))],
  );
}
