import "server-only";
import { cache } from "react";
import { pool } from "@/lib/db";
import type { User } from "@/lib/user";

/* The people on this platform as others see them: by the name they chose, never by the student
   number, which is what they sign in with. */

export type Person = {
  id: number;
  name: string;
  handle: string | null;
  role: User["role"];
  /** Null before their first rated contest. */
  rating: number | null;
  /** Changes with the picture; null without one. */
  picture: string | null;
  /** On my list. */
  friend: boolean;
};

/** Columns for a Person. $1 is always who is looking. */
export const PERSON = `u.id::int, u.display_name as name, u.handle, u.role, r.rating,
  extract(epoch from a.at)::bigint::text as picture,
  exists (select 1 from friends f where f.user_id = $1 and f.friend_id = u.id) as friend`;
export const PEOPLE = `users u left join user_ratings r on r.user_id = u.id left join avatars a on a.user_id = u.id`;

/** These people, by id. */
export async function peopleById(me: User, ids: number[]) {
  if (ids.length === 0) return new Map<number, Person>();
  const { rows } = await pool.query<Person>(
    `select ${PERSON} from ${PEOPLE} where u.id = any($2)`,
    [me.id, [...new Set(ids)]],
  );
  return new Map(rows.map((p) => [p.id, p]));
}

export type Ranked = Person & { contests: number; cleared: number };

/** Everyone who can sign in, best rating first; people without one last. */
export async function ranking(me: User, friendsOnly: boolean) {
  const { rows } = await pool.query<Ranked>(
    `select ${PERSON},
            (select count(*)::int from ratings x where x.user_id = u.id) as contests,
            coalesce(d.n, 0) as cleared
       from ${PEOPLE} left join (select user_id, count(*)::int as n from cleared group by 1) d on d.user_id = u.id
      where u.allowlisted and (u.role = 'student' or r.rating is not null or u.id = $1)
        and (not $2 or u.id = $1 or exists (select 1 from friends f where f.user_id = $1 and f.friend_id = u.id))
      order by r.rating desc nulls last, cleared desc, name`,
    [me.id, friendsOnly],
  );
  return rows;
}

export type Profile = Person & {
  /** Beside a handle, when they want it shown, and always for problem setters. */
  real_name: string | null;
  bio: string | null;
  link: string | null;
  joined: Date;
  allowlisted: boolean;
  /** How many people have them on their list. */
  friends_of: number;
};

/** By id or by handle, however it is written. */
export const profile = cache(async (me: User, who: string) => {
  const { rows } = await pool.query<Profile>(
    `select ${PERSON}, u.bio, u.link, u.created_at as joined, u.allowlisted,
            case when u.handle is not null and ($3 or u.id = $1 or u.prefs->>'real_name' = 'true') then u.name end as real_name,
            (select count(*)::int from friends f where f.friend_id = u.id) as friends_of
       from ${PEOPLE} where ${/^\d{1,15}$/.test(who) ? "u.id = $2::bigint" : "lower(u.handle) = lower($2)"}`,
    [me.id, who, me.isSetter],
  );
  return rows[0] as Profile | undefined;
});

/** Every chosen name, in lower case. */
export const handles = cache(async () => {
  const { rows } = await pool.query<{ handle: string }>(
    "select lower(handle) as handle from users where handle is not null",
  );
  return new Set(rows.map((r) => r.handle));
});

export type Entrant = Person & { official: boolean };

/** Who registered for a contest. */
export async function entrants(me: User, contestId: string) {
  const { rows } = await pool.query<Entrant>(
    `select ${PERSON}, e.official from ${PEOPLE} join contest_entries e on e.participant_id = u.id
      where e.contest_id = $2 order by e.official desc, r.rating desc nulls last, name`,
    [me.id, contestId],
  );
  return rows;
}

/** What the leaderboard adds to the API's rows: titles, friends and how ratings moved. */
export type BoardPeople = {
  people: Record<number, Person>;
  /** Participants who are a friend, or have one on their team. */
  friends: number[];
  /** Once a rated contest is final. */
  moves: Record<number, { before: number; after: number }>;
};

export async function boardPeople(
  me: User,
  c: { id: string; kind: "individual" | "team" },
  ids: number[],
): Promise<BoardPeople> {
  if (c.kind === "team") {
    const { rows } = await pool.query<{ id: number }>(
      `select distinct m.team_id::int as id from contest_team_members m join friends f on f.friend_id = m.user_id
        where m.contest_id = $1 and f.user_id = $2`,
      [c.id, me.id],
    );
    return { people: {}, friends: rows.map((r) => r.id), moves: {} };
  }
  const [people, { rows }] = await Promise.all([
    peopleById(me, ids),
    pool.query<{ id: number; before: number; after: number }>(
      "select user_id::int as id, before, after from ratings where contest_id = $1",
      [c.id],
    ),
  ]);
  return {
    people: Object.fromEntries(people),
    friends: [...people.values()].filter((p) => p.friend).map((p) => p.id),
    moves: Object.fromEntries(rows.map(({ id, ...m }) => [id, m])),
  };
}
