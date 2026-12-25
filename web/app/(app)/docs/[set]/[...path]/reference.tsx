"use client";
import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";

/** A page of the reference. Its links to our own pages don't load the site anew, its buttons copy. */
export function Reference({ html }: { html: string }) {
  const router = useRouter();
  async function click(e: MouseEvent<HTMLElement>) {
    if (!(e.target instanceof Element)) return;
    const copy = e.target.closest<HTMLButtonElement>("button[data-copy]");
    if (copy) {
      await navigator.clipboard.writeText(
        input(copy.parentElement?.querySelector("pre")?.textContent ?? ""),
      );
      copy.textContent = "Copied";
      setTimeout(() => (copy.textContent = "Copy"), 1600);
      return;
    }
    const href = e.target.closest("a")?.getAttribute("href");
    if (!href?.startsWith("/") || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    router.push(href);
  }
  return (
    <article
      className="statement ref"
      onClick={click}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/** Without the prompts and what Python answered. */
const input = (code: string) =>
  /^(>>>|In \[)/m.test(code)
    ? code
        .split("\n")
        .flatMap(
          (l) => l.match(/^\s*(?:>>>|\.\.\.|In \[\d+\]:) ?(.*)$/)?.[1] ?? [],
        )
        .join("\n")
    : code;
