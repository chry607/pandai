import { Suspense } from "react";
import { packages } from "@/lib/reference";
import { PackagesNav } from "./nav";
import type { SetRow } from "./tree";

export default function DocsLayout({ children }: LayoutProps<"/docs">) {
  const sets = packages().map((s): SetRow => ({
    slug: s.id,
    title: s.title,
    version: s.version,
  }));
  return (
    <div className="docs">
      <Suspense
        fallback={<nav className="docs-nav" aria-label="Package docs" />}
      >
        <PackagesNav sets={sets} />
      </Suspense>
      {children}
    </div>
  );
}
