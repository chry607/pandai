import { ArrowUpRight } from "lucide-react";

/** Beside a problem. In a new tab, so that the page keeps its place and its chosen file. */
export function PackageDocs() {
  return (
    <a href="/docs" target="_blank" className="button">
      Package docs
      <ArrowUpRight aria-hidden />
      <span className="sr-only">(opens a new tab)</span>
    </a>
  );
}
