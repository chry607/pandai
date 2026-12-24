import "server-only";
import { cache } from "react";
import { pool } from "@/lib/db";
import type { Person } from "@/lib/people";
import { OPEN_TASK } from "@/lib/play";
import type { User } from "@/lib/user";

/* The forum. A thread is a post with a title; its replies are posts under it, oldest first. */

export const KINDS = {
  discussion: "Discussion",
  announcement: "News",
  editorial: "Editorial",
  solution: "Solution",
} as const;
export type Kind = keyof typeof KINDS;
/** What only problem setters may post. */
export const OFFICIAL_KINDS: Kind[] = ["announcement", "editorial"];

/** Somebody's name in a post: @handle, with the same letters as the database allows. */
export const MENTION = /(?<![\w@/.])@([A-Za-z][\w.-]{1,18}\w)/g;

export type Post = {
  id: string;
  root_id: string | null;
  kind: Kind;
  title: string | null;
  body: string;
  created_at: Date;
  edited_at: Date | null;
  deleted: boolean;
  likes: number;
  liked: boolean;
  author: Person;
};
export type Thread = Post & {
  title: string;
  task_id: string | null;
  task_title: string | null;
  contest_id: string | null;
  contest_title: string | null;
  pinned: boolean;
  locked: boolean;
  /** Students can see it: it is not about a problem they can't see yet. */
  open: boolean;
  replies: number;
  /** When somebody last wrote in it. */
  last_at: Date;
};

const POST = `p.id::text, p.root_id::text, p.kind, p.title, case when p.deleted_at is null then p.body else '' end as body,
  p.created_at, p.edited_at, p.deleted_at is not null as deleted,
  (select count(*)::int from post_likes l where l.post_id = p.id) as likes,
  exists (select 1 from post_likes l where l.post_id = p.id and l.user_id = $1) as liked,
  json_build_object('id', u.id, 'name', u.display_name, 'handle', u.handle, 'role', u.role, 'rating', r.rating,
    'picture', extract(epoch from a.at)::bigint::text) as author`;
const FROM = `posts p join users u on u.id = p.user_id left join user_ratings r on r.user_id = u.id
  left join avatars a on a.user_id = u.id`;
const THREAD = `select ${POST}, p.task_id, t.title as task_title, p.contest_id::text, c.title as contest_title,
    p.pinned, p.locked, p.task_id is null or ${OPEN_TASK} as open, x.n as replies, coalesce(x.last, p.created_at) as last_at
  from ${FROM} left join tasks t on t.id = p.task_id left join contests c on c.id = p.contest_id
  cross join lateral (select count(*)::int as n, max(created_at) as last from posts y
    where y.root_id = p.id and y.deleted_at is null) x
  where p.root_id is null and ($2 or p.task_id is null or ${OPEN_TASK})`;

export const PER_PAGE = 30;
export type Filter = {
  kind?: Kind;
  task?: string;
  contest?: string;
  by?: number;
  query?: string;
};

/** Threads, pinned ones first, then by the last thing written. What is deleted is gone from here. */
export async function threads(
  me: User,
  f: Filter = {},
  limit = PER_PAGE,
  offset = 0,
) {
  const { rows } = await pool.query<Thread>(
    `${THREAD} and p.deleted_at is null and ($3::text is null or p.kind = $3) and ($4::text is null or p.task_id = $4)
        and ($5::bigint is null or p.contest_id = $5) and ($6::bigint is null or p.user_id = $6)
        and ($7::text is null or p.title ilike $7 or p.body ilike $7)
      order by p.pinned and $6::bigint is null and $7::text is null desc, last_at desc limit $8 offset $9`,
    [
      me.id,
      me.isSetter,
      f.kind ?? null,
      f.task ?? null,
      f.contest ?? null,
      f.by ?? null,
      f.query ?? null,
      limit,
      offset,
    ],
  );
  return rows;
}

export const thread = cache(async (me: User, id: string) => {
  if (!/^\d{1,15}$/.test(id)) return undefined;
  const { rows } = await pool.query<Thread>(`${THREAD} and p.id = $3`, [
    me.id,
    me.isSetter,
    id,
  ]);
  return rows[0] as Thread | undefined;
});

export async function replies(me: User, rootId: string) {
  const { rows } = await pool.query<Post>(
    `select ${POST} from ${FROM} where p.root_id = $2 and p.deleted_at is null order by p.created_at, p.id`,
    [me.id, rootId],
  );
  return rows;
}

/** Why I can't write now, or null. Nobody shares anything in here while a contest runs. */
export async function closedFor(me: User) {
  if (me.isSetter) return null;
  const { rows } = await pool.query<{ title: string }>(
    "select title from contests where start_at <= now() and end_at > now() limit 1",
  );
  return rows[0] ? `The forum is read-only while ${rows[0].title} runs.` : null;
}
