import type { Metadata } from "next";
import { Head, Page } from "@/components/page";
import { Prose } from "@/components/prose";
import { PACKAGES } from "@/lib/docs";

export const metadata: Metadata = { title: PACKAGES.title };

export default function PackagesPage() {
  return (
    <Page>
      <Head title={PACKAGES.title} />
      <article className="doc">
        <Prose text={PACKAGES.intro} />
        {PACKAGES.parts.map((p) => (
          <section key={p.slug} id={p.slug} aria-labelledby={`${p.slug}-title`}>
            <h2 id={`${p.slug}-title`}>{p.title}</h2>
            <Prose text={p.text} />
          </section>
        ))}
      </article>
    </Page>
  );
}
