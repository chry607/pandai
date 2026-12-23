import "server-only";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { cache } from "react";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";

export type Admin = {
  id: number;
  name: string | null;
  studentNumber: string | null;
  authRole: string | null;
};

/**
 * The signed-in admin, or a redirect (signed out) / 404 (not an admin).
 * Every admin page and server action calls this itself: a layout's check does not protect
 * the pages under it, and server actions can be called directly.
 */
export const requireAdmin = cache(async (): Promise<Admin> => {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/");
  const { rows } = await pool.query<{
    id: number;
    name: string | null;
    student_number: string | null;
    must_set_password: boolean;
  }>(
    "select id, name, student_number, must_set_password from users where email = lower($1) and role = 'admin' and allowlisted",
    [session.user.email],
  );
  if (!rows[0]) notFound();
  if (rows[0].must_set_password) redirect("/set-password");
  const authRole = (session.user as { role?: string | null }).role ?? null;
  return {
    id: rows[0].id,
    name: rows[0].name,
    studentNumber: rows[0].student_number,
    authRole,
  };
});

/** Modal's own hard stop per month (PLAN.md §12), and the point where the API stops grading mocks. */
export const MODAL_BUDGET_USD = 30;
export const MODAL_GUARD_USD = Number(process.env.MODAL_BUDGET_GUARD ?? 29); // api/quotas.py
/** The Neon project behind this site (web/.neon). */
export const NEON_PROJECT_ID = "holy-morning-03010571";

/** Database roles as the admin pages name them. */
export const ROLE_LABEL: Record<string, string> = {
  student: "Student",
  coach: "Problem setter",
  admin: "Admin",
};

/** Placeholder sign-in email for a student number (students never give one; .invalid never delivers). */
export const loginEmail = (studentNumber: string) =>
  `${studentNumber}@students.pandai.invalid`;

/** The Neon branches of this project, by id, as people call them. */
const BRANCH_NAME: Record<string, string> = {
  "br-small-sky-bix6d43j": "production",
  "br-damp-feather-bico151w": "Dev",
};

/** The Neon branch this deployment's DATABASE_URL points at, read from Postgres itself. */
export const currentBranch = cache(async () => {
  const { rows } = await pool.query<{ id: string | null }>(
    "select current_setting('neon.branch_id', true) as id",
  );
  const id = rows[0]?.id ?? null;
  return { id, name: id ? (BRANCH_NAME[id] ?? id) : "local" };
});
