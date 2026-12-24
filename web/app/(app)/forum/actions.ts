"use server";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { pool } from "@/lib/db";
import {
  closedFor,
  type Kind,
  KINDS,
  MENTION,
  OFFICIAL_KINDS,
  thread,
} from "@/lib/forum";
import { notify } from "@/lib/notifications";
import { problem } from "@/lib/play";
import { requireSetter } from "@/lib/setter";
import { requireUser, type User } from "@/lib/user";
import type { Done } from "../actions";

const no = (error: string): Done & { ok: false } => ({ ok: false, error });
const text = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
const MAX_BODY = 20_000;
/** In an hour, so that nobody floods the forum by accident or on purpose. */
const MAX_THREADS = 5;
const MAX_REPLIES = 40;

/** What the form says about a thread, checked. */
async function read(me: User, form: FormData) {
  const title = text(form, "title");
  const body = text(form, "body");
  const kind = text(form, "kind") || "discussion";
  if (title.length < 3 || title.length > 150)
    return no("Give it a title of 3 to 150 characters.");
  if (!body || body.length > MAX_BODY)
    return no(
      `Write something, up to ${MAX_BODY.toLocaleString("en")} characters.`,
    );
  if (!Object.hasOwn(KINDS, kind)) return no("Choose what kind of post it is.");
  if (OFFICIAL_KINDS.includes(kind as Kind) && !me.isSetter)
    return no("Only problem setters post news and editorials.");
  const task = text(form, "task") || null;
  // The ones I can see: a post must not tell that a hidden problem exists.
  const about = task ? await problem(me, task) : null;
  if (about === undefined) return no("Choose a problem you can see.");
  const open = about === null || about.state === "open";
  if (kind === "announcement" && !open)
    return no(
      "Students can’t see that problem yet, so they could not read this.",
    );
  if ((kind === "editorial" || kind === "solution") && !task)
    return no("Say which problem it solves.");
  const contest = text(form, "contest");
  return {
    ok: true as const,
    values: [
      kind,
      title,
      body,
      task,
      /^\d{1,15}$/.test(contest) ? contest : null,
    ],
    title,
    body,
    kind,
    open,
  };
}

/** Tells the people a new post names, and returns them. */
async function mention(
  me: User,
  body: string,
  id: string,
  root: { id: string; title: string; open: boolean },
) {
  const names = [...body.matchAll(MENTION)].map((m) => m[1].toLowerCase());
  if (names.length === 0 || !root.open) return [];
  const { rows } = await pool.query<{ id: string }>(
    "select id::text from users where lower(handle) = any($1) and id <> $2 limit 20",
    [names, me.id],
  );
  const people = rows.map((r) => r.id);
  await notify(
    people,
    "reply",
    `mention:${id}`,
    `${me.name} named you in “${root.title}”`,
    `/forum/${root.id}#p${id}`,
  );
  return people;
}

export async function createThread(form: FormData): Promise<Done> {
  const me = await requireUser();
  const closed = await closedFor(me);
  if (closed) return no(closed);
  const t = await read(me, form);
  if (!t.ok) return t;
  const { rows } = await pool.query<{ id: string }>(
    `insert into posts (user_id, kind, title, body, task_id, contest_id)
     select $1, $2, $3, $4, $5, (select id from contests where id = $6) where $7 or (select count(*) from posts
       where user_id = $1 and root_id is null and created_at > now() - interval '1 hour') < ${MAX_THREADS}
     returning id::text`,
    [me.id, ...t.values, me.isSetter],
  );
  if (!rows[0]) return no("That is a lot at once. Try again in an hour.");
  const { id } = rows[0];
  await mention(me, t.body, id, { id, title: t.title, open: t.open });
  if (t.kind === "announcement") {
    const everyone = await pool.query<{ id: string }>(
      "select id::text from users where id <> $1 and allowlisted",
      [me.id],
    );
    await notify(
      everyone.rows.map((r) => r.id),
      "news",
      `post:${id}`,
      t.title,
      `/forum/${id}`,
    );
  }
  redirect(`/forum/${id}`);
}

export async function reply(rootId: string, form: FormData): Promise<Done> {
  const me = await requireUser();
  const closed = await closedFor(me);
  if (closed) return no(closed);
  const root = await thread(me, rootId);
  if (!root || root.deleted) return no("This thread no longer exists.");
  if (root.locked && !me.isSetter) return no("This thread is closed.");
  const body = text(form, "body");
  if (!body || body.length > MAX_BODY)
    return no(
      `Write something, up to ${MAX_BODY.toLocaleString("en")} characters.`,
    );
  const { rows } = await pool.query<{ id: string }>(
    `insert into posts (root_id, user_id, body) select $1, $2, $3 where (select count(*) from posts
       where user_id = $2 and root_id is not null and created_at > now() - interval '1 hour') < ${MAX_REPLIES}
     returning id::text`,
    [root.id, me.id, body],
  );
  if (!rows[0]) return no("That is a lot at once. Try again in an hour.");
  const named = await mention(me, body, rows[0].id, root);
  // Everyone who wrote in it and can still see it. One line per thread, which says the latest.
  const others = await pool.query<{ id: string }>(
    `select distinct p.user_id::text as id from posts p join users u on u.id = p.user_id
      where (p.id = $1 or p.root_id = $1) and p.user_id <> $2 and p.user_id <> all($3::bigint[])
        and ($4 or u.role <> 'student')`,
    [root.id, me.id, named, root.open],
  );
  await notify(
    others.rows.map((r) => r.id),
    "reply",
    `thread:${root.id}`,
    `${me.name} in “${root.title}”: ${body.replace(/\s+/g, " ").slice(0, 100)}`,
    `/forum/${root.id}#p${rows[0].id}`,
  );
  refresh();
  return { ok: true };
}

/** A post I wrote; a problem setter may also change or delete what others wrote. */
const MAY = "id = $1 and (user_id = $2 or $3) and deleted_at is null";

export async function editPost(id: string, form: FormData): Promise<Done> {
  const me = await requireUser();
  const closed = await closedFor(me);
  if (closed) return no(closed);
  const { rows } = await pool.query<{ root_id: string | null }>(
    `select root_id::text from posts where ${MAY}`,
    [id, me.id, me.isSetter],
  );
  if (!rows[0]) return no("You can’t change this post.");
  if (rows[0].root_id === null) {
    const t = await read(me, form);
    if (!t.ok) return t;
    await pool.query(
      `update posts set kind = $4, title = $5, body = $6, task_id = $7,
              contest_id = (select id from contests where id = $8), edited_at = now() where ${MAY}`,
      [id, me.id, me.isSetter, ...t.values],
    );
    redirect(`/forum/${id}`);
  }
  const body = text(form, "body");
  if (!body || body.length > MAX_BODY)
    return no(
      `Write something, up to ${MAX_BODY.toLocaleString("en")} characters.`,
    );
  await pool.query(
    `update posts set body = $4, edited_at = now() where ${MAY}`,
    [id, me.id, me.isSetter, body],
  );
  refresh();
  return { ok: true };
}

export async function deletePost(id: string): Promise<Done> {
  const me = await requireUser();
  const { rows } = await pool.query<{ root_id: string | null }>(
    `update posts set deleted_at = now(), pinned = false where ${MAY} returning root_id::text`,
    [id, me.id, me.isSetter],
  );
  if (!rows[0]) return no("You can’t delete this post.");
  if (rows[0].root_id === null) redirect("/forum");
  refresh();
  return { ok: true };
}

export async function setLike(id: string, on: boolean): Promise<Done> {
  const me = await requireUser();
  await pool.query(
    on
      ? `insert into post_likes (post_id, user_id) select id, $2 from posts
          where id = $1 and user_id <> $2 and deleted_at is null on conflict do nothing`
      : "delete from post_likes where post_id = $1 and user_id = $2",
    [id, me.id],
  );
  refresh();
  return { ok: true };
}

/** Problem setters: keeps a thread on top, or closes it to new replies. */
export async function setThread(
  id: string,
  what: "pinned" | "locked",
  on: boolean,
): Promise<Done> {
  await requireSetter();
  if (what !== "pinned" && what !== "locked") return no("Reload the page.");
  await pool.query(
    `update posts set ${what} = $2 where id = $1 and root_id is null`,
    [id, on],
  );
  refresh();
  return { ok: true };
}
