import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache, Suspense } from "react";
import { Bones, Head, Page } from "@/components/page";
import { Prose } from "@/components/prose";
import { ToHash } from "@/components/to-hash";
import { DOCS } from "@/lib/docs";
import { problems } from "@/lib/play";
import { CATEGORY } from "@/lib/syllabus";
import { requireUser } from "@/lib/user";

type Props = PageProps<"/syllabus/[page]">;

export const generateStaticParams = () => DOCS.map((d) => ({ page: d.slug }));

const find = async (params: Props["params"]) => {
  const { page } = await params;
  const at = DOCS.findIndex((d) => d.slug === page);
  return { at, d: DOCS[at] };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params)).d?.title ?? "Syllabus" };
}

export default function DocPage(props: Props) {
  return (
    <Suspense
      fallback={
        <Page>
          <Bones head />
        </Page>
      }
    >
      <Doc {...props} />
    </Suspense>
  );
}

async function Doc({ params }: Props) {
  const { at, d } = await find(params);
  if (!d) notFound();
  const next = DOCS[at + 1];
  return (
    <Page>
      <Head title={d.title} back={{ href: "/syllabus", label: "Syllabus" }} />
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
            {d.group === "Topics" && (
              <Suspense>
                <Practise topic={p.slug} />
              </Suspense>
            )}
          </section>
        ))}
        {next && (
          <p>
            <Link
              href={`/syllabus/${next.slug}`}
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

const mine = cache(async () => problems(await requireUser()));

/** Problems on this topic, where there are any. */
async function Practise({ topic }: { topic: string }) {
  const rows = (await mine()).filter((p) => p.topics.includes(topic));
  if (rows.length === 0) return null;
  return (
    <p className="doc-practise">
      Practise it:{" "}
      {rows.map((p, i) => (
        <span key={p.id}>
          {i > 0 && ", "}
          <Link
            href={`/problems/${p.id}`}
            className="link"
            transitionTypes={["forward"]}
          >
            {p.title}
          </Link>
          {p.cleared && " (cleared)"}
        </span>
      ))}
    </p>
  );
}
