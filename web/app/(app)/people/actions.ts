"use server";
import { refresh } from "next/cache";
import { pool } from "@/lib/db";
import { requireSetter } from "@/lib/setter";
import { requireUser } from "@/lib/user";
import type { Done } from "../actions";

/** Puts somebody on my list of friends, or takes them off. Only I see the list. */
export async function setFriend(id: number, on: boolean): Promise<Done> {
  const me = await requireUser();
  if (!Number.isSafeInteger(id) || id === me.id)
    return { ok: false, error: "Choose somebody else." };
  await pool.query(
    on
      ? `insert into friends (user_id, friend_id) select $1, id from users where id = $2 on conflict do nothing`
      : "delete from friends where user_id = $1 and friend_id = $2",
    [me.id, id],
  );
  refresh();
  return { ok: true };
}

/** Problem setters: takes back a name, text or picture that has no place here. */
export async function resetProfile(id: number): Promise<Done> {
  const me = await requireSetter();
  await pool.query(
    `with gone as (delete from avatars where user_id = (select id from users where id = $1 and (role = 'student' or $2)))
     update users set handle = null, bio = null, link = null where id = $1 and (role = 'student' or $2)`,
    [id, me.isAdmin],
  );
  refresh();
  return { ok: true };
}
