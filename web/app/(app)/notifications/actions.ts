"use server";
import { pool } from "@/lib/db";
import { requireUser } from "@/lib/user";

/** Marks some of my notifications as read; all of them without a list. */
export async function markRead(ids?: string[]) {
  const me = await requireUser();
  await pool.query(
    `update notifications set read_at = now()
      where user_id = $1 and read_at is null and ($2::bigint[] is null or id = any($2))`,
    [me.id, ids?.filter((i) => /^\d{1,15}$/.test(i)) ?? null],
  );
}
