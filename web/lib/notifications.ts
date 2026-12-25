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
/** A contest I am in that is on (left > 0, in ms) or has just ended. */
export type Ending = {
  id: string;
  title: string;
  left: number;
  final: boolean;
};
export type Unread = {
  count: number;
  bulletins: Bulletin[];
  endings: Ending[];
};

/** What is new for me. An old announcement or ending no longer interrupts anybody. */
export async function unread(me: User) {
  const { rows } = await pool.query<Unread>(
    `select count(*)::int as count,
            coalesce(json_agg(json_build_object('id', id::text, 'text', text, 'href', href) order by at)
              filter (where kind = 'announcement' and at > now() - interval '12 hours'), '[]') as bulletins,
            (select coalesce(json_agg(json_build_object('id', c.id::text, 'title', c.title,
                      'left', (extract(epoch from c.end_at - now()) * 1000)::bigint,
                      'final', c.finalized_at is not null) order by c.end_at desc), '[]')
               from contests c
              where c.start_at <= now() and c.end_at > now() - interval '12 hours'
                and (c.created_by = $1
                  or exists (select 1 from contest_team_members m where m.contest_id = c.id and m.user_id = $1)
                  or c.kind = 'individual' and exists (select 1 from contest_entries e
                       where e.contest_id = c.id and e.participant_id = $1))) as endings
       from notifications where user_id = $1 and read_at is null`,
    [me.id],
  );
  return rows[0];
}

/**
 * Opening the page a notification leads to is reading it; the page that lists them shows them all.
 * An announcement that is read this way doesn't pop up any more: its page shows it.
 */
export async function readOn(me: User, path: string) {
  await pool.query(
    `update notifications set read_at = now() where user_id = $1 and read_at is null
        and ($2 = '/notifications' or split_part(split_part(href, '#', 1), '?', 1) = $2)`,
    [me.id, path],
  );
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
