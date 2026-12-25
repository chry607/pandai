import Link from "next/link";
import { Head, Page } from "@/components/page";
import { Prose } from "@/components/prose";
import { ToHash } from "@/components/to-hash";
import type { Doc, Part } from "@/lib/docs";
import { CATEGORY } from "@/lib/syllabus";

/** One page of the syllabus or about PandAI. */
export function DocView({
  d,
  back,
  next,
  after,
}: {
  d: Doc;
  back?: { href: string; label: string };
  next?: { href: string; title: string };
  /** Goes below each part. */
  after?: (p: Part) => React.ReactNode;
}) {
  return (
    <Page>
      <Head title={d.title} back={back} />
      <article className="doc">
        <Prose text={d.intro} />
        {d.parts.map((p) => (
          <section key={p.slug} id={p.slug} aria-labelledby={`${p.slug}-title`}>
            <h2 id={`${p.slug}-title`}>
              <a href={`#${p.slug}`}>{p.title}</a>
            </h2>
            {p.topic && (
              <p className="muted">
                {CATEGORY[p.topic.category]},{" "}
                {p.topic.level === "C" ? "core" : "extended"}. Expected:{" "}
                {p.topic.expects}
              </p>
            )}
            <Prose text={p.text} />
            {after?.(p)}
          </section>
        ))}
        {next && (
          <p>
            <Link
              href={next.href}
              className="link"
              transitionTypes={["forward"]}
            >
              Next: {next.title}
            </Link>
          </p>
        )}
      </article>
      <ToHash />
    </Page>
  );
}
