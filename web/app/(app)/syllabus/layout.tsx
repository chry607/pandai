import { Suspense } from "react";
import { DOCS } from "@/lib/docs";
import { type NavPage, SyllabusNav } from "./nav";

const pages = DOCS.map(({ slug, title, group, parts }): NavPage => ({
  slug,
  title,
  group,
  parts: parts.map(({ slug, title }) => ({ slug, title })),
}));

export default function SyllabusLayout({ children }: LayoutProps<"/syllabus">) {
  return (
    <div className="docs">
      <Suspense fallback={<nav className="docs-nav" aria-label="Syllabus" />}>
        <SyllabusNav pages={pages} />
      </Suspense>
      {children}
    </div>
  );
}
