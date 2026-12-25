"use client";
import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { Branch } from "@/lib/reference";

export type SetRow = { slug: string; title: string; version: string };

/** Python and the contest's packages. Each unfolds to its chapters, and those to their pages. */
export function Tree({ sets, onOpen }: { sets: SetRow[]; onOpen: () => void }) {
  const path = decodeURIComponent(usePathname());
  return (
    <ul className="tree">
      {sets.map((s) => (
        <Package key={s.slug} s={s} path={path} onOpen={onOpen} />
      ))}
    </ul>
  );
}

/** Folded or not: as somebody left it, but unfolded when one arrives inside. */
function useFold(inside: boolean, path: string) {
  const [open, setOpen] = useState(inside);
  const [was, setWas] = useState(path);
  if (was !== path) {
    setWas(path);
    if (inside) setOpen(true);
  }
  return [open, () => setOpen(!open)] as const;
}

function Package({
  s,
  path,
  onOpen,
}: {
  s: SetRow;
  path: string;
  onOpen: () => void;
}) {
  const home = `/docs/${s.slug}`;
  const inside = path === home || path.startsWith(`${home}/`);
  const [open, toggle] = useFold(inside, path);
  const [branches, setBranches] = useState<Branch[]>();
  const [failed, setFailed] = useState(false);
  const missing = open && !branches && !failed;
  useEffect(() => {
    if (!missing) return;
    const stop = new AbortController();
    fetch(`/api/docs/${s.slug}`, { signal: stop.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.statusText))))
      .then(setBranches)
      .catch(() => stop.signal.aborted || setFailed(true));
    return () => stop.abort();
  }, [missing, s.slug]);
  return (
    <li>
      <div className="tree-set">
        <button
          type="button"
          aria-expanded={open}
          aria-label={`Contents of ${s.title}`}
          onClick={toggle}
        >
          <ChevronRight aria-hidden />
        </button>
        <Link
          href={home}
          prefetch={false}
          aria-current={path === home ? "page" : undefined}
          onClick={onOpen}
        >
          {s.title} <small className="num">{s.version}</small>
        </Link>
      </div>
      {open &&
        (branches ? (
          <ul>
            {branches.map((b) => (
              <Chapter
                key={b.name}
                b={b}
                set={s.slug}
                path={path}
                onOpen={onOpen}
              />
            ))}
          </ul>
        ) : (
          <p className="muted small">
            {failed ? (
              <button
                type="button"
                className="link"
                onClick={() => setFailed(false)}
              >
                It didn’t load. Try again
              </button>
            ) : (
              "Loading…"
            )}
          </p>
        ))}
    </li>
  );
}

function Chapter({
  b,
  set,
  path,
  onOpen,
}: {
  b: Branch;
  set: string;
  path: string;
  onOpen: () => void;
}) {
  const href = (p: string) => `/docs/${set}/${p}`;
  const inside = b.pages.some(([p]) => href(p) === path);
  const [open, toggle] = useFold(inside, path);
  return (
    <li>
      <button
        type="button"
        className="tree-chapter"
        aria-expanded={open}
        onClick={toggle}
      >
        <ChevronRight aria-hidden />
        <span>{b.name}</span>
        <small className="num">{b.pages.length}</small>
      </button>
      {open && (
        <ul>
          {b.pages.map(([p, title]) => (
            <li key={p}>
              <Link
                href={href(p)}
                prefetch={false}
                ref={href(p) === path ? show : undefined}
                aria-current={href(p) === path ? "page" : undefined}
                onClick={onOpen}
              >
                {/* Below numpy, numpy.argsort is argsort. */}
                {title.startsWith(`${set}.`)
                  ? title.slice(set.length + 1)
                  : title}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/** Brings the page one is reading into view, without moving the page itself. */
function show(a: HTMLAnchorElement | null) {
  const nav = a?.closest(".docs-nav");
  if (!a || !nav) return;
  const box = nav.getBoundingClientRect();
  const { top, bottom } = a.getBoundingClientRect();
  if (top < box.top || bottom > box.bottom)
    nav.scrollTop += top - box.top - box.height / 2;
}
