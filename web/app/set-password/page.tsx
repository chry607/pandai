import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Welcome } from "@/components/welcome";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { SetPasswordForm } from "./form";

export const metadata: Metadata = {
  title: "Choose your password · PandAI",
  robots: { index: false },
};

export default function SetPasswordPage() {
  return (
    <Welcome>
      <div>
        <h1 className="welcome-title">Choose your password.</h1>
        <p className="welcome-lede">
          An admin set the one you signed in with. Replace it with one only you
          know.
        </p>
      </div>
      <Suspense fallback={null}>
        <Form />
      </Suspense>
    </Welcome>
  );
}

// Signed in only; anyone may change their password here, flagged or not.
async function Form() {
  await connection();
  const { data: session } = await auth.getSession();
  if (!session?.user) redirect("/");
  const { rows } = await pool.query<{ student_number: string | null }>(
    "select student_number from users where email = lower($1)",
    [session.user.email],
  );
  return (
    <SetPasswordForm username={rows[0]?.student_number ?? session.user.email} />
  );
}
