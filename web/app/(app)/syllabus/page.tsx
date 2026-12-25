import type { Metadata } from "next";
import Link from "next/link";
import { Head, Page, Section } from "@/components/page";
import { DOCS } from "@/lib/docs";

export const metadata: Metadata = { title: "Syllabus" };

export default function SyllabusPage() {
  return (
    <Page>
      <Head title="Syllabus">
        Notes on every topic of the ICAIC syllabus, each with code that runs in
        a contest. Topics marked “extended” only come with material that
        explains them.
      </Head>
      {(["Topics", "Guides"] as const).map((g) => (
        <Section key={g} title={g}>
          <dl className="docs-index">
            {DOCS.filter((d) => d.group === g).map((d) => (
              <div key={d.slug}>
                <dt>
                  <Link href={`/syllabus/${d.slug}`} className="link">
                    {d.title}
                  </Link>
                </dt>
                <dd>
                  {d.parts.map((p, i) => (
                    <span key={p.slug}>
                      {i > 0 && ", "}
                      <Link href={`/syllabus/${d.slug}#${p.slug}`}>
                        {p.title}
                      </Link>
                      {p.topic?.level === "E" && " (extended)"}
                    </span>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </Section>
      ))}
    </Page>
  );
}
