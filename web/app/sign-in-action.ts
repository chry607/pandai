"use server";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";

export type SignInState = { error: string } | null;

// Same message for an unknown student number and a wrong password, so the form
// does not reveal which student numbers exist.
const WRONG = "Wrong student number or password.";
const UNAVAILABLE = "Sign-in is unavailable right now. Try again in a moment.";

export async function signInWithStudentNumber(
  _prev: SignInState,
  form: FormData,
): Promise<SignInState> {
  const studentNumber = String(form.get("studentNumber") ?? "").trim();
  const password = String(form.get("password") ?? "");
  // Student numbers are exactly 9 digits, no dash: 202401096.
  if (!/^\d{9}$/.test(studentNumber) || !password) return { error: WRONG };

  let user:
    | {
        email: string;
        role: string;
        allowlisted: boolean;
        must_set_password: boolean;
      }
    | undefined;
  try {
    const { rows } = await pool.query<{
      email: string;
      role: string;
      allowlisted: boolean;
      must_set_password: boolean;
    }>(
      "select email, role, allowlisted, must_set_password from users where student_number = $1",
      [studentNumber],
    );
    user = rows[0];
  } catch (e) {
    console.error("student number lookup failed", e);
    return { error: UNAVAILABLE };
  }
  if (!user) return failed(studentNumber, "unknown_number", WRONG);
  if (!user.allowlisted) return failed(studentNumber, "disabled", WRONG);

  const { error } = await auth.signIn.email({ email: user.email, password });
  if (error) {
    // Logged so a refused origin or unverified email is not mistaken for a wrong password.
    console.warn(
      "sign-in: Neon Auth refused",
      error.status,
      error.code,
      error.message,
    );
    const known = error.status !== undefined && error.status < 500;
    const reason = !known
      ? "unavailable"
      : error.code === "BANNED_USER"
        ? "disabled"
        : "wrong_password";
    return failed(studentNumber, reason, known ? WRONG : UNAVAILABLE);
  }
  await record(studentNumber, true, null);
  // A password an admin set is one the admin knows: replace it before anything else.
  if (user.must_set_password) redirect("/set-password");
  redirect(user.role === "admin" ? "/admin" : "/account");
}

async function failed(
  studentNumber: string,
  reason: string,
  message: string,
): Promise<SignInState> {
  await record(studentNumber, false, reason);
  return { error: message };
}

// The admin dashboard's sign-in log. Failing to write it never blocks a sign-in.
async function record(
  studentNumber: string,
  ok: boolean,
  reason: string | null,
) {
  try {
    await pool.query(
      "insert into sign_in_attempts (student_number, ok, reason) values ($1, $2, $3)",
      [studentNumber, ok, reason],
    );
  } catch (e) {
    console.error("could not record sign-in attempt", e);
  }
}
