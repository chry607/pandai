import { Suspense } from "react";
import { contents, DOCS } from "@/lib/docs";
import { SyllabusNav } from "./nav";

export default function SyllabusLayout({ children }: LayoutProps<"/syllabus">) {
  return (
    <div className="docs">
      <Suspense fallback={<nav className="docs-nav" aria-label="Syllabus" />}>
        <SyllabusNav pages={contents(DOCS)} />
      </Suspense>
      {children}
    </div>
  );
}
