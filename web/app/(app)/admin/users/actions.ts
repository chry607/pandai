"use server";
import { randomInt } from "node:crypto";
import { refresh } from "next/cache";
import { loginEmail, requireAdmin, ROLE_LABEL } from "@/lib/admin";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import type { Done } from "../../actions";

export type Created = {
  ok: true;
  name: string;
  studentNumber: string;
  role: string;
  password: string;
};
type Refused = { ok: false; error: string };
export type PasswordResult = { ok: true; password: string } | Refused;

// The website creates students and problem setters only; admins come from `admin.py add-login`.
const CREATABLE = new Set(["student", "coach"]);
const NEEDS_ADMIN_ROLE =
  "Neon Auth refused: your account does not have Neon Auth's admin role. In a terminal: neon neon-auth user set-role <your auth user id> --roles admin --branch <this site's branch>.";

/** 12 characters from an alphabet without look-alikes (no 0/O, 1/l/I). */
function newPassword() {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 12 }, () => abc[randomInt(abc.length)]).join("");
}

function authError(error: { status?: number; message?: string }) {
  if (error.status === 401 || error.status === 403) return NEEDS_ADMIN_ROLE;
  return `Neon Auth refused (${error.status ?? "no status"}): ${error.message ?? "unknown error"}`;
}

export async function createUser(form: FormData): Promise<Created | Refused> {
  await requireAdmin();
  const name = String(form.get("name") ?? "")
    .trim()
    .replace(/\s+/g, " ");
  const studentNumber = String(form.get("studentNumber") ?? "").trim();
  const role = String(form.get("role") ?? "");
  let password = String(form.get("password") ?? "");

  if (!name || name.length > 100)
    return { ok: false, error: "Enter a name (up to 100 characters)." };
  if (!/^\d{9}$/.test(studentNumber))
    return {
      ok: false,
      error: "The student number must be exactly 9 digits, e.g. 202401096.",
    };
  if (!CREATABLE.has(role))
    return { ok: false, error: "Choose Student or Problem setter." };
  if (password && password.length < 8)
    return {
      ok: false,
      error:
        "The password must be at least 8 characters, or leave it blank to generate one.",
    };
  password ||= newPassword();

  const email = loginEmail(studentNumber);
  const client = await pool.connect();
  try {
    await client.query("begin");
    const taken = await client.query(
      "select 1 from users where student_number = $1 or email = $2",
      [studentNumber, email],
    );
    if (taken.rowCount) {
      await client.query("rollback");
      return { ok: false, error: `${studentNumber} already has an account.` };
    }
    await client.query(
      "insert into users (email, name, role, student_number, must_set_password) values ($1, $2, $3, $4, true)",
      [email, name, role, studentNumber],
    );
    // The users row commits only if Neon Auth accepts the account, so the two never disagree.
    const { error } = await auth.admin.createUser({
      email,
      password,
      name,
      role: "user",
    });
    if (error) {
      await client.query("rollback");
      console.warn(
        "admin createUser refused",
        error.status,
        error.code,
        error.message,
      );
      return { ok: false, error: authError(error) };
    }
    await client.query("commit");
  } catch (e) {
    await client.query("rollback").catch(() => {});
    console.error("create user failed", e);
    return {
      ok: false,
      error: "Could not save the account. Nothing was created; try again.",
    };
  } finally {
    client.release();
  }
  refresh();
  return { ok: true, name, studentNumber, role: ROLE_LABEL[role], password };
}

const NO_ACCOUNT: Refused = {
  ok: false,
  error: "This person has no sign-in account.",
};

/** The Neon Auth user id for one of our users, and whether it is the admin themself. */
async function target(id: number) {
  const admin = await requireAdmin();
  const { rows } = await pool.query<{ id: number; auth_id: string | null }>(
    `select u.id, a.id::text as auth_id from users u left join neon_auth."user" a on a.email = u.email where u.id = $1`,
    [Number(id)],
  );
  return { row: rows[0], self: rows[0]?.id === admin.id };
}

export async function resetPassword(userId: number): Promise<PasswordResult> {
  const { row } = await target(userId);
  if (!row?.auth_id) return NO_ACCOUNT;
  const password = newPassword();
  const { error } = await auth.admin.setUserPassword({
    userId: row.auth_id,
    newPassword: password,
  });
  if (error) return { ok: false, error: authError(error) };
  // Sessions opened with the old password end now, and they choose their own at the next sign-in.
  await auth.admin.revokeUserSessions({ userId: row.auth_id });
  await pool.query("update users set must_set_password = true where id = $1", [
    row.id,
  ]);
  refresh();
  return { ok: true, password };
}

export async function setDisabled(
  userId: number,
  disable: boolean,
): Promise<Done> {
  const { row, self } = await target(userId);
  if (!row) return NO_ACCOUNT;
  if (self) return { ok: false, error: "You can’t disable yourself." };
  // This alone keeps them out of every page and the API; banning also ends their open sessions.
  await pool.query("update users set allowlisted = $1 where id = $2", [
    disable !== true,
    row.id,
  ]);
  if (row.auth_id) {
    const { error } = disable
      ? await auth.admin.banUser({
          userId: row.auth_id,
          banReason: "Disabled by an admin",
        })
      : await auth.admin.unbanUser({ userId: row.auth_id });
    if (error) console.warn("ban/unban refused", error.status, error.message);
  }
  refresh();
  return { ok: true };
}

export async function signOutEverywhere(userId: number): Promise<Done> {
  const { row } = await target(userId);
  if (!row?.auth_id) return NO_ACCOUNT;
  const { error } = await auth.admin.revokeUserSessions({
    userId: row.auth_id,
  });
  if (error) return { ok: false, error: authError(error) };
  refresh();
  return { ok: true };
}
