"use server";
import { refresh } from "next/cache";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { NEWS, type News, type Prefs, readPrefs } from "@/lib/prefs";
import { requireUser } from "@/lib/user";
import type { Done } from "../actions";

const no = (error: string): Done => ({ ok: false, error });
const text = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();

/** Changes some preferences and keeps the others. */
const keep = (id: number, some: Partial<Prefs>) =>
  pool.query("update users set prefs = prefs || $2::jsonb where id = $1", [
    id,
    JSON.stringify(some),
  ]);

export async function saveProfile(form: FormData): Promise<Done> {
  const me = await requireUser();
  const handle = text(form, "handle");
  const bio = text(form, "bio");
  const link = text(form, "link");
  if (handle && !/^[A-Za-z][A-Za-z0-9_.-]{1,18}[A-Za-z0-9_]$/.test(handle))
    return no(
      "A name has 3 to 20 letters, digits, dots, dashes or underscores. It starts with a letter and ends with a letter or digit.",
    );
  if (/^(admin|coach|setter|pandai|icaic)$/i.test(handle) && !me.isSetter)
    return no("That name could be mistaken for the people who run this site.");
  if (bio.length > 500) return no("Keep the text under 500 characters.");
  if (link && !(URL.canParse(link) && /^https?:\/\/[^\s]{1,190}$/i.test(link)))
    return no("The link must be a web address that starts with https://.");
  try {
    await pool.query(
      "update users set handle = $2, bio = $3, link = $4 where id = $1",
      [me.id, handle || null, bio || null, link || null],
    );
  } catch (e) {
    if ((e as { code?: string }).code === "23505")
      return no(`${handle} is taken. Try another name.`);
    throw e;
  }
  await keep(me.id, { real_name: form.get("real_name") === "on" });
  refresh();
  return { ok: true };
}

const STARTS: [string, (b: Buffer) => boolean][] = [
  ["image/jpeg", (b) => b.subarray(0, 3).toString("hex") === "ffd8ff"],
  ["image/png", (b) => b.subarray(0, 4).toString("hex") === "89504e47"],
  ["image/webp", (b) => b.subarray(8, 12).toString("latin1") === "WEBP"],
];

/** The picture as the browser made it small; without one, back to the first letter. */
export async function savePicture(form: FormData): Promise<Done> {
  const me = await requireUser();
  const file = form.get("picture");
  if (!(file instanceof Blob))
    await pool.query("delete from avatars where user_id = $1", [me.id]);
  else {
    if (file.size > 100_000) return no("That picture is too large.");
    const bytes = Buffer.from(await file.arrayBuffer());
    // What it is, not what it says it is: other people's browsers will open it.
    const type = STARTS.find(([, is]) => is(bytes))?.[0];
    if (!type) return no("That is not a JPEG, PNG or WebP picture.");
    await pool.query(
      `insert into avatars (user_id, type, bytes) values ($1, $2, $3)
       on conflict (user_id) do update set type = excluded.type, bytes = excluded.bytes, at = now()`,
      [me.id, type, bytes],
    );
  }
  refresh();
  return { ok: true };
}

export async function saveLook(
  look: Pick<Prefs, "theme" | "accent" | "motion">,
): Promise<Done> {
  const me = await requireUser();
  const { theme, accent, motion } = readPrefs(look);
  await keep(me.id, { theme, accent, motion });
  return { ok: true };
}

export async function saveNews(form: FormData): Promise<Done> {
  const me = await requireUser();
  await keep(me.id, {
    mute: (Object.keys(NEWS) as News[]).filter((k) => form.get(k) !== "on"),
  });
  refresh();
  return { ok: true };
}

export async function changePassword(form: FormData): Promise<Done> {
  await requireUser();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  if (next.length < 8) return no("Use at least 8 characters.");
  if (next !== form.get("again"))
    return no("The two new passwords are not the same.");
  const { error } = await auth.changePassword({
    currentPassword: current,
    newPassword: next,
    revokeOtherSessions: true,
  });
  if (!error) return { ok: true };
  if (error.code === "invalid_credentials")
    return no("Your current password is not right.");
  console.error("change password failed", error.status, error.code);
  return no(
    error.status !== undefined && error.status < 500 && error.message
      ? error.message
      : "Could not save your password right now. Try again in a moment.",
  );
}
