"use client";
import { Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Found } from "@/lib/reference";

export type SetName = { slug: string; title: string };

/**
 * The search of the package docs, with the keys of DevDocs: / goes to the field, a package's name and
 * Tab keeps to that package, the arrows choose, Enter opens, Escape clears. `children` show while the
 * field is empty.
 */
export function RefSearch({
  sets,
  within = "",
  children,
}: {
  sets: SetName[];
  /** The package whose names come first. */
  within?: string;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [text, setText] = useState("");
  const [only, setOnly] = useState<SetName>();
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ key: string; hits: Found[] }>();
  const query = text.trim();
  const ask = new URLSearchParams({
    q: query,
    in: only?.slug ?? within,
    ...(only && { only: "1" }),
  }).toString();

  useEffect(() => {
    if (!query) return;
    const stop = new AbortController();
    const wait = setTimeout(async () => {
      try {
        const r = await fetch(`/api/docs?${ask}`, { signal: stop.signal });
        if (!r.ok) return;
        setFound({ key: ask, hits: await r.json() });
        setAt(0);
      } catch {} // the next letter was typed
    }, 120);
    return () => {
      clearTimeout(wait);
      stop.abort();
    };
  }, [query, ask]);

  useEffect(() => {
    const slash = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.target instanceof Element &&
        e.target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      e.preventDefault();
      field.current?.focus();
      field.current?.select();
    };
    document.addEventListener("keydown", slash);
    return () => document.removeEventListener("keydown", slash);
  }, []);

  const hits = found?.hits ?? [];
  const settled = found?.key === ask;
  // "num" and Tab: numpy.
  const word = query.toLowerCase();
  const scope =
    word && !only
      ? sets.find((s) =>
          [s.slug, s.title].some((n) => n.toLowerCase().startsWith(word)),
        )
      : undefined;
  const clear = () => {
    setText("");
    setFound(undefined);
  };
  /** The results stay beside the page, except where they are above it. */
  const opened = () => {
    if (matchMedia("(max-width: 1080px)").matches) clear();
  };
  const move = (to: number) => {
    setAt(to);
    list.current?.children[to]?.scrollIntoView({ block: "nearest" });
  };

  function key(e: React.KeyboardEvent) {
    if (e.key === "Tab" && scope && !e.shiftKey) {
      e.preventDefault();
      setOnly(scope);
      clear();
    } else if (e.key === "Backspace" && !text) setOnly(undefined);
    else if (e.key === "Escape") {
      e.preventDefault();
      if (!text) setOnly(undefined);
      clear();
    } else if (e.key === "ArrowDown" && hits.length) {
      e.preventDefault();
      move(Math.min(at + 1, hits.length - 1));
    } else if (e.key === "ArrowUp" && hits.length) {
      e.preventDefault();
      move(Math.max(at - 1, 0));
    }
  }

  return (
    <>
      <form
        className="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (!query) return;
          const to =
            (settled && hits[at]?.href) ||
            `/search?q=${encodeURIComponent(query)}`;
          router.push(to);
          opened();
        }}
      >
        <Search aria-hidden />
        <input
          ref={field}
          type="search"
          className="input"
          placeholder={only ? `In ${only.title}…` : "argsort, pd.merge…"}
          aria-label={
            only
              ? `Find a function or class in ${only.title}`
              : "Find a function or class in the package docs"
          }
          aria-keyshortcuts="/"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={key}
        />
      </form>
      {only && (
        <button
          type="button"
          className="docs-only"
          onClick={() => {
            setOnly(undefined);
            field.current?.focus();
          }}
        >
          Only {only.title}
          <X aria-hidden />
          <span className="sr-only">: search all packages again</span>
        </button>
      )}
      {scope && (
        <p className="docs-tip">
          <kbd>Tab</kbd> to search only {scope.title}
        </p>
      )}
      {query ? (
        <ul className="docs-hits" ref={list}>
          {hits.map((h, i) => (
            <li key={h.href}>
              <Link
                href={h.href}
                prefetch={false}
                data-at={i === at || undefined}
                onClick={() => {
                  setAt(i);
                  opened();
                }}
              >
                {h.title}
                <small>{h.set}</small>
              </Link>
            </li>
          ))}
          {hits.length === 0 && (
            <li className="muted small">
              {settled ? "Nothing is called that." : "Looking…"}
            </li>
          )}
        </ul>
      ) : (
        children
      )}
      <p className="sr-only" role="status">
        {query && settled
          ? hits.length
            ? `${hits.length} results. ${hits[at]?.title}, ${hits[at]?.set}`
            : "No results"
          : ""}
      </p>
    </>
  );
}
