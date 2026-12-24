import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";
import type { Person } from "@/lib/people";
import { rankOf, titleOf } from "@/lib/rating";

export const personHref = (p: Pick<Person, "id" | "handle">) =>
  `/people/${p.handle ?? p.id}`;

/** A name in the colour of its title, leading to the profile. */
export function Who({
  p,
  className = "",
}: {
  p: Pick<Person, "id" | "name" | "handle" | "rating">;
  className?: string;
}) {
  return (
    <Link
      href={personHref(p)}
      className={`who ${className}`}
      data-rank={p.rating === null ? undefined : rankOf(p.rating)}
      title={
        p.rating === null ? undefined : `${titleOf(p.rating)}, ${p.rating}`
      }
      transitionTypes={["forward"]}
    >
      {p.name}
    </Link>
  );
}

/** Soft fills for people without a picture; the dark letter reads on every one (over 6:1). */
const FILLS = [
  "#de969b",
  "#8fd0dd",
  "#e8c85e",
  "#b9a6dc",
  "#9bd8a4",
  "#fcb9ab",
  "#c99aa9",
];

export function Avatar({
  p,
  size = 32,
}: {
  p: Pick<Person, "id" | "name" | "picture">;
  size?: number;
}) {
  return (
    <span
      className="avatar"
      style={
        {
          "--size": `${size}px`,
          "--c": FILLS[p.id % FILLS.length],
        } as CSSProperties
      }
      aria-hidden
    >
      {p.picture ? (
        <Image
          src={`/people/${p.id}/picture?v=${p.picture}`}
          alt=""
          width={size}
          height={size}
          unoptimized
        />
      ) : (
        [...p.name][0].toUpperCase()
      )}
    </span>
  );
}
