import { Newsreader } from "next/font/google";
import Image from "next/image";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { auth } from "@/lib/auth/server";
import oblation from "@/public/oblation.jpg";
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
      <figure className="welcome-photo">
        <Image
          src={oblation}
          alt="The Oblation statue at UP Diliman, arms outstretched, in silhouette against a dusk sky"
          fill
          preload
          sizes="(max-width: 860px) 100vw, 42vw"
        />
        {/* CC BY-SA 4.0 requires this credit to stay visible. */}
        <figcaption>
          Photo:{" "}
          <a href="https://commons.wikimedia.org/w/index.php?curid=192539172">
            Kej Andrés
          </a>
          ,{" "}
          <a href="https://creativecommons.org/licenses/by-sa/4.0/">
            CC BY-SA 4.0
          </a>
        </figcaption>
      </figure>

      <div className="welcome-body">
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
  const { data: session } = await auth.getSession();
  if (session?.user) redirect("/account");
  return null;
}
