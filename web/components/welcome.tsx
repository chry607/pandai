import Image from "next/image";
import { ViewTransition } from "react";
import oblation from "@/public/oblation.jpg";
import "@/app/styles/welcome.css";

/** The two screens before the app: the Oblation at dusk on one side, one thing to do on the other. */
export function Welcome({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="swap" exit="swap" default="none">
      <main className="welcome">
        <figure className="welcome-photo">
          <Image
            src={oblation}
            alt="The Oblation statue at UP Diliman, arms outstretched, in silhouette against a dusk sky"
            fill
            preload
            placeholder="blur"
            sizes="(max-width: 860px) 100vw, 44vw"
          />
          {/* CC BY-SA 4.0 requires the credit to stay visible. */}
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
          <p className="wordmark">
            Pand<i>AI</i>
          </p>
          {children}
        </div>
      </main>
    </ViewTransition>
  );
}
