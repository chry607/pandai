import Image from "next/image";
import oblation from "@/public/oblation.jpg";

/** The welcome pages' picture. CC BY-SA 4.0 requires the credit to stay visible. */
export function OblationPhoto() {
  return (
    <figure className="welcome-photo">
      <Image
        src={oblation}
        alt="The Oblation statue at UP Diliman, arms outstretched, in silhouette against a dusk sky"
        fill
        preload
        sizes="(max-width: 860px) 100vw, 42vw"
      />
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
  );
}
