import type { Metadata } from "next";
import { Newsreader } from "next/font/google";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { OblationPhoto } from "../oblation-photo";
import { PandaiLogo } from "../pandai-logo";
import { SetPasswordForm } from "./form";
import "../welcome.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-newsreader",
});

export const metadata: Metadata = {
  title: "Choose your password · PandAI",
  robots: { index: false },
};

export default function SetPasswordPage() {
  return (
    <main className={`welcome ${newsreader.variable}`}>
      <OblationPhoto />
      <div className="welcome-body">
        <PandaiLogo className="welcome-logo" priority />
        <h1 className="welcome-title">
          <span className="welcome-line">Choose your password.</span>
        </h1>
        <p className="welcome-lead">
          The password you signed in with was set by an admin. Replace it with
          one only you know.
        </p>
        <section className="welcome-signin" aria-label="New password">
          <Suspense fallback={null}>
            <Form />
          </Suspense>
        </section>
      </div>
    </main>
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
