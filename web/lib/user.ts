import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { type Prefs, readPrefs } from "@/lib/prefs";

export type User = {
  id: number;
  /** What everybody sees: the handle, or else the real name (users.display_name). */
  name: string;
  realName: string | null;
  handle: string | null;
  /** Changes with the picture; null without one. */
  picture: string | null;
  studentNumber: string | null;
  role: "student" | "coach" | "admin";
  /** Problem setters and admins: they see every submission and the unfrozen leaderboard. */
  isSetter: boolean;
  isAdmin: boolean;
  prefs: Prefs;
};

/**
 * The signed-in, allowlisted user, or a redirect: to / when signed out or disabled, to
 * /set-password while they still have the password an admin handed out.
 */
export const requireUser = cache(async (): Promise<User> => {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/");
  const { rows } = await pool.query<{
    id: number;
    name: string | null;
    display_name: string;
    handle: string | null;
    picture: string | null;
    prefs: unknown;
    student_number: string | null;
    role: User["role"];
    must_set_password: boolean;
  }>(
    `select u.id, name, display_name, handle, prefs, student_number, role, must_set_password,
            extract(epoch from a.at)::bigint::text as picture
       from users u left join avatars a on a.user_id = u.id where email = lower($1) and allowlisted`,
    [session.user.email],
  );
  const me = rows[0];
  if (!me) redirect("/");
  if (me.must_set_password) redirect("/set-password");
  return {
    id: Number(me.id), // bigint arrives as a string; the API sends numbers
    name: me.display_name,
    realName: me.name,
    handle: me.handle,
    picture: me.picture,
    studentNumber: me.student_number,
    role: me.role,
    isSetter: me.role === "coach" || me.role === "admin",
    isAdmin: me.role === "admin",
    prefs: readPrefs(me.prefs),
  };
});
