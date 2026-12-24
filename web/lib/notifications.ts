import "server-only";
import { pool } from "@/lib/db";
import type { User } from "@/lib/user";

/* Notifications are written by the database's notify_people (api/schema.sql), for the API and the
   website alike. */

export type Note = {
  id: string;
  kind: string;
  text: string;
  href: string;
  at: Date;
  read_at: Date | null;
};

/** An announcement that pops up, on whatever page somebody is. */
export type Bulletin = { id: string; text: string; href: string };
export type Unread = { count: number; bulletins: Bulletin[] };

/** What is new for me. An old announcement no longer interrupts anybody. */
export async function unread(me: User) {
  const { rows } = await pool.query<Unread>(
    `select count(*)::int as count,
            coalesce(json_agg(json_build_object('id', id::text, 'text', text, 'href', href) order by at)
              filter (where kind = 'announcement' and at > now() - interval '12 hours'), '[]') as bulletins
       from notifications where user_id = $1 and read_at is null`,
    [me.id],
  );
  return rows[0];
}

export async function notifications(me: User) {
  const { rows } = await pool.query<Note>(
    `select id::text, kind, text, href, at, read_at from notifications
      where user_id = $1 order by at desc limit 100`,
    [me.id],
  );
  return rows;
}

/** Tells these people, except those who switched this kind off. `key`: news about the same thing replaces it. */
export async function notify(
  people: (number | string)[],
  kind: "announcement" | "answer" | "reply" | "news",
  key: string,
  text: string,
  href: string,
) {
  if (people.length > 0)
    await pool.query("select notify_people($1::bigint[], $2, $3, $4, $5)", [
      people,
      kind,
      key,
      text,
      href,
    ]);
}
