import "server-only";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";

export type User = {
  id: number;
  name: string | null;
  studentNumber: string | null;
  role: "student" | "coach" | "admin";
  /** Problem setters and admins: they see every submission and the unfrozen leaderboard. */
  isSetter: boolean;
  isAdmin: boolean;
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
    student_number: string | null;
    role: User["role"];
    must_set_password: boolean;
  }>(
    "select id, name, student_number, role, must_set_password from users where email = lower($1) and allowlisted",
    [session.user.email],
  );
  const me = rows[0];
  if (!me) redirect("/");
  if (me.must_set_password) redirect("/set-password");
  return {
    id: Number(me.id), // bigint arrives as a string; the API sends numbers

    name: me.name,
    studentNumber: me.student_number,
    role: me.role,
    isSetter: me.role === "coach" || me.role === "admin",
    isAdmin: me.role === "admin",
  };
});
