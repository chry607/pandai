"use server";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";

export type SignInState = { error: string } | null;

// Same message for an unknown student number and a wrong password, so the form
// does not reveal which student numbers exist.
const WRONG = "Wrong student number or password.";

export async function signInWithStudentNumber(_prev: SignInState, form: FormData): Promise<SignInState> {
  const studentNumber = String(form.get("studentNumber") ?? "").replace(/\D/g, "");
  const password = String(form.get("password") ?? "");
  if (!studentNumber || !password) return { error: WRONG };

  let email: string | undefined;
  try {
    const { rows } = await pool.query<{ email: string }>(
      "select email from users where student_number = $1 and allowlisted",
      [studentNumber],
    );
    email = rows[0]?.email;
  } catch (e) {
    console.error("student number lookup failed", e);
    return { error: "Sign-in is unavailable right now. Try again in a moment." };
  }
  if (!email) return { error: WRONG };

  const { error } = await auth.signIn.email({ email, password });
  if (error) {
    return { error: error.status && error.status < 500 ? WRONG : "Sign-in is unavailable right now. Try again in a moment." };
  }
  redirect("/account");
}
