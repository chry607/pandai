import Link from "next/link";

/** The contest's problems side by side, for a page that shows one of them at a time. */
export function ProblemChoice({
  problems,
  current,
  href,
}: {
  problems: { id: string; letter: string; title: string }[];
  current: string;
  href: (id: string) => string;
}) {
  return (
    <nav className="choose" aria-label="Problem">
      {problems.map((p) => (
        <Link
          key={p.id}
          href={href(p.id)}
          scroll={false}
          title={p.title}
          aria-label={`${p.letter}. ${p.title}`}
          aria-current={p.id === current ? "page" : undefined}
        >
          {p.letter}
        </Link>
      ))}
    </nav>
  );
}
