"use server";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";

export type SignInState = { error: string } | null;

// Same message for an unknown student number and a wrong password, so the form
// does not reveal which student numbers exist.
const WRONG = "Wrong student number or password.";

export async function signInWithStudentNumber(_prev: SignInState, form: FormData): Promise<SignInState> {
  const studentNumber = String(form.get("studentNumber") ?? "").trim();
  const password = String(form.get("password") ?? "");
  // Student numbers are exactly 9 digits, no dash: 202401096.
  if (!/^\d{9}$/.test(studentNumber) || !password) return { error: WRONG };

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
  if (!email) {
    console.warn("sign-in: no allowlisted user with that student number");
    return { error: WRONG };
  }

  const { error } = await auth.signIn.email({ email, password });
  if (error) {
    // Logged so a refused origin or unverified email is not mistaken for a wrong password.
    console.warn("sign-in: Neon Auth refused", error.status, error.code, error.message);
    return { error: error.status && error.status < 500 ? WRONG : "Sign-in is unavailable right now. Try again in a moment." };
  }
  redirect("/account");
}
