import { Newsreader } from "next/font/google";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { OblationPhoto } from "./oblation-photo";
import { SignInForm } from "./sign-in-form";
import { SignOutButton } from "./sign-out-button";
import "./welcome.css";

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["300", "400", "500"],
  variable: "--font-newsreader",
});

export default function Welcome() {
  return (
    <main className={`welcome ${newsreader.variable}`}>
      <OblationPhoto />

      <div className="welcome-body">
        <h1 className="welcome-title">
          <span className="welcome-line welcome-line-past">
            Singapore, 2026.
          </span>
          <span className="welcome-line">Paris, 2027.</span>
        </h1>
        <p className="welcome-brand">
          Pand<span>AI</span>
        </p>

        <Suspense fallback={<section className="welcome-signin" />}>
          <Entry />
        </Suspense>
      </div>
    </main>
  );
}

// auth.getSession() reads cookies, so this part renders per request.
async function Entry() {
  await connection();
  // This page is public, so proxy.ts does not refresh the session here. An expired cookie makes
  // getSession try to rewrite it, which a page may not do: treat that visitor as signed out.
  const session = await auth.getSession().then(
    (r) => r.data,
    () => null,
  );
  const me = session?.user
    ? await pool
        .query<{
          name: string | null;
          role: string;
          must_set_password: boolean;
        }>(
          "select name, role, must_set_password from users where email = lower($1) and allowlisted",
          [session.user.email],
        )
        .then((r) => r.rows[0])
    : undefined;

  if (!session?.user || !me)
    return (
      <section className="welcome-signin" aria-labelledby="signin-heading">
        <h2 id="signin-heading" className="welcome-signin-heading">
          Sign in
        </h2>
        <SignInForm />
      </section>
    );

  const name = me.name || session.user.name || "you";
  // Where "proceed" leads: a handed-out password is replaced first; admins have the dashboard.
  // Students have no page of their own yet, so they get only the sign-out.
  const next = me.must_set_password
    ? "/set-password"
    : me.role === "admin"
      ? "/admin"
      : null;
  return (
    <section className="welcome-signin" aria-labelledby="signin-heading">
      <h2 id="signin-heading" className="welcome-signin-heading">
        Welcome back, {name}.
      </h2>
      <div className="signed-in">
        {next && (
          <Link href={next} className="signin-button">
            Proceed as {name}
          </Link>
        )}
        <SignOutButton className="signout-button">Log out</SignOutButton>
      </div>
    </section>
  );
}
