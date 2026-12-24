"use client";
import { Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Folding } from "@/components/folding";

export type NavPage = {
  slug: string;
  title: string;
  group: string;
  parts: { slug: string; title: string }[];
};

/** The syllabus and the guides. */
export function SyllabusNav({ pages }: { pages: NavPage[] }) {
  const here = usePathname().split("/")[2] ?? "";
  return (
    <nav className="docs-nav" aria-label="Syllabus">
      <TopicSearch pages={pages}>
        <Contents pages={pages} here={here} />
      </TopicSearch>
    </nav>
  );
}

/** Finds a topic by its name while one types. Enter opens the first, or searches the texts. */
function TopicSearch({
  pages,
  children,
}: {
  pages: NavPage[];
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [text, setText] = useState("");
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const hits = pages.flatMap((p) =>
    p.parts
      .filter((x) => words.every((w) => x.title.toLowerCase().includes(w)))
      .map((x) => ({
        href: `/syllabus/${p.slug}#${x.slug}`,
        title: x.title,
        page: p.title,
      })),
  );
  const everywhere = `/search?q=${encodeURIComponent(text.trim())}`;
  return (
    <>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!words.length) return;
          router.push(hits[0]?.href ?? everywhere);
          setText("");
        }}
      >
        <Search aria-hidden />
        <input
          type="search"
          className="input"
          placeholder="Attention, clustering…"
          aria-label="Find a topic"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      {words.length ? (
        <ul className="docs-hits" aria-live="polite">
          {hits.map((h) => (
            <li key={h.href}>
              <Link href={h.href} onClick={() => setText("")}>
                {h.title}
                <small>{h.page}</small>
              </Link>
            </li>
          ))}
          <li>
            <Link href={everywhere}>Search the texts too</Link>
          </li>
        </ul>
      ) : (
        children
      )}
    </>
  );
}

function Contents({ pages, here }: { pages: NavPage[]; here: string }) {
  return (
    <Folding>
      {(close) =>
        [...new Set(pages.map((p) => p.group))].map((g) => (
          <div key={g}>
            <h2>{g}</h2>
            <ul>
              {pages
                .filter((p) => p.group === g)
                .map((p) => (
                  <li key={p.slug}>
                    <Link
                      href={`/syllabus/${p.slug}`}
                      aria-current={here === p.slug ? "page" : undefined}
                      onClick={close}
                    >
                      {p.title}
                    </Link>
                    {here === p.slug && p.parts.length > 0 && (
                      <ul>
                        {p.parts.map((x) => (
                          <li key={x.slug}>
                            <a href={`#${x.slug}`} onClick={close}>
                              {x.title}
                            </a>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))
      }
    </Folding>
  );
}
