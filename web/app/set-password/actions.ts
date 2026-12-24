"use server";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { landing } from "@/lib/landing";

export type SetPasswordState = { error: string } | null;

const MIN = 8;

export async function setOwnPassword(
  _prev: SetPasswordState,
  form: FormData,
): Promise<SetPasswordState> {
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/");

  const current = String(form.get("current") ?? "");
  const next = String(form.get("password") ?? "");
  const again = String(form.get("again") ?? "");
  if (next.length < MIN) return { error: `Use at least ${MIN} characters.` };
  if (next !== again)
    return { error: "The two new passwords are not the same." };
  if (next === current)
    return {
      error: "Choose a password different from the one you were given.",
    };

  // Neon Auth checks the temporary password, stores the new one and ends every other session,
  // so anyone who signed in with the password the admin handed out is signed out.
  const { error } = await auth.changePassword({
    currentPassword: current,
    newPassword: next,
    revokeOtherSessions: true,
  });
  if (error) {
    if (error.status !== undefined && error.status < 500) {
      console.warn("set password refused", error.status, error.code);
      return {
        error:
          error.code === "invalid_credentials"
            ? "The password you were given is not right."
            : (error.message ?? "That password was refused. Try another."),
      };
    }
    console.error("set password failed", error.status, error.message);
    return {
      error: "Could not save your password right now. Try again in a moment.",
    };
  }

  const { rows } = await pool.query<{ role: string }>(
    "update users set must_set_password = false where email = lower($1) returning role",
    [session.user.email],
  );
  redirect(await landing(session.user.email, rows[0]?.role));
}
