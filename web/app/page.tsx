import { Newsreader } from "next/font/google";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/auth/server";
import { OblationPhoto } from "./oblation-photo";
import { PandaiLogo } from "./pandai-logo";
import { SignInForm } from "./sign-in-form";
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
        <PandaiLogo className="welcome-logo" priority />
        <h1 className="welcome-title">
          <span className="welcome-line welcome-line-past">
            Singapore, 2026.
          </span>
          <span className="welcome-line">Paris, 2027.</span>
        </h1>
        <p className="welcome-lead">
          <strong>PandAI</strong>, the ICAIC mock contest platform by University
          of the Philippines Diliman
        </p>

        <section className="welcome-signin" aria-labelledby="signin-heading">
          <h2 id="signin-heading" className="welcome-signin-heading">
            Sign in
          </h2>
          <Suspense fallback={null}>
            <SignedInRedirect />
          </Suspense>
          <SignInForm />
        </section>
      </div>
    </main>
  );
}

// auth.getSession() reads cookies, so this part renders per request.
async function SignedInRedirect() {
  await connection();
  // This page is public, so proxy.ts does not refresh the session here. An expired cookie makes
  // getSession try to rewrite it, which a page may not do: treat that visitor as signed out.
  const session = await auth.getSession().then(
    (r) => r.data,
    () => null,
  );
  if (session?.user) redirect("/account");
  return null;
}
