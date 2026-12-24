import { pool } from "@/lib/db";

/** Where each role lands after signing in. */
export const HOME: Record<string, string> = {
  admin: "/admin",
  coach: "/setter",
  student: "/home",
};
export const USING_HREF = "/about/using";

/** Where to go now: the guide the first time, noted in users.prefs, then the role's home. */
export async function landing(email: string, role: string) {
  try {
    const { rowCount } = await pool.query(
      `update users set prefs = prefs || '{"welcomed": true}'
        where email = lower($1) and not prefs ? 'welcomed'`,
      [email],
    );
    if (rowCount) return USING_HREF;
  } catch (e) {
    console.error("could not note the first sign-in", e); // never blocks a sign-in
  }
  return HOME[role] ?? "/";
}
