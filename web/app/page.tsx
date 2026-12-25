import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { SignOut } from "@/components/shell";
import { Welcome } from "@/components/welcome";
import { auth } from "@/lib/auth/server";
import { pool } from "@/lib/db";
import { HOME } from "@/lib/home";
import { SignInForm } from "./sign-in-form";

export default function WelcomePage() {
  return (
    <Welcome>
      <div>
        <h1 className="cities">
          <span className="city past">
            Singapore, 2026<span>.</span>
            <span className="horizon" aria-hidden>
              <i />
            </span>
          </span>
          <span className="city next">
            Paris, 2027<span className="stop">.</span>
            <span className="horizon" aria-hidden>
              <i style={{ viewTransitionName: "sun" }} />
            </span>
          </span>
        </h1>
        <p className="welcome-lede">
          Practice and mock contests for UP Diliman’s ICAIC team.
        </p>
      </div>
      {/* The form is there from the start and stays, so nothing typed is lost. Somebody who is
          already signed in gets the panel in its place (welcome.css). */}
      <div className="entry">
        <SignInForm />
        <Suspense>
          <SignedIn />
        </Suspense>
      </div>
    </Welcome>
  );
}

// auth.getSession() reads cookies, so this part renders per request.
async function SignedIn() {
  await connection();
  // This page is public, so proxy.ts does not refresh the session here. An expired cookie makes
  // getSession try to rewrite it, which a page may not do: treat that visitor as signed out.
  const session = await auth.getSession().then(
    (r) => r.data,
    () => null,
  );
  if (!session?.user) return null;
  const { rows } = await pool.query<{
    name: string | null;
    role: string;
    must_set_password: boolean;
  }>(
    "select name, role, must_set_password from users where email = lower($1) and allowlisted",
    [session.user.email],
  );
  const me = rows[0];
  if (!me) return null;

  const name = me.name || session.user.name || "you";
  return (
    <section className="welcome-form" aria-labelledby="back-heading">
      <h2 id="back-heading">You’re signed in as {name}.</h2>
      <Link
        // A password an admin handed out is replaced first.
        href={me.must_set_password ? "/set-password" : HOME[me.role]}
        className="button primary"
      >
        Go to PandAI
      </Link>
      <SignOut className="button">Sign out</SignOut>
    </section>
  );
}
