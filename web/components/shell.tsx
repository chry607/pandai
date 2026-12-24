"use client";
import { ChevronDown, LogOut, Menu, Search, X } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { signOut } from "@/app/(app)/actions";

export type NavGroup = {
  title: string;
  /** Its name in the bar, for a group that is a menu there. */
  short?: string;
  items: { href: string; label: string }[];
};

/** The page one is on. The longest match: /setter/contests/3 belongs to /setter/contests. */
function useCurrent(groups: NavGroup[]) {
  const path = usePathname();
  return groups
    .flatMap((g) => g.items)
    .filter((i) => path === i.href || path.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

const SUN = (
  <span className="sun on-edge" style={{ viewTransitionName: "sun" }} />
);

/** The sun, where one of these pages is the one you are on. */
export function Sun({ at }: { at: string[] }) {
  const path = usePathname();
  return at.some((h) => path === h || path.startsWith(`${h}/`)) ? SUN : null;
}

/**
 * The menu across the top: pages in a row, the groups with a short name as menus. The sun stands on the
 * bar's edge below the page you are on, and rolls along it when you go elsewhere.
 */
export function BarNav({ groups }: { groups: NavGroup[] }) {
  const current = useCurrent(groups);
  // From here on the welcome page skips its opening: the sun just goes back to its place there.
  useEffect(() => {
    document.documentElement.dataset.inside = "";
  }, []);
  return (
    <nav className="bar" aria-label="Main">
      {groups.map((g) => {
        if (!g.short)
          return g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={i.href === current ? "page" : undefined}
            >
              {i.label}
              {i.href === current && SUN}
            </Link>
          ));
        const inside = g.items.some((i) => i.href === current);
        return (
          <Flyout
            key={g.title}
            inside={inside}
            label={
              <>
                {g.short}
                <ChevronDown aria-hidden />
                {inside && SUN}
              </>
            }
          >
            <p>{g.title}</p>
            {g.items.map((i) => (
              <Link
                key={i.href}
                href={i.href}
                aria-current={i.href === current ? "page" : undefined}
              >
                {i.label}
              </Link>
            ))}
          </Flyout>
        );
      })}
    </nav>
  );
}

/**
 * A name in the bar with a few links below it. A <details>, so that it opens without our JavaScript too:
 * while the page still loads, or when something in the browser stops it.
 */
export function Flyout({
  label,
  name,
  inside,
  className = "",
  children,
}: {
  label: React.ReactNode;
  /** For a label without words. */
  name?: string;
  /** The page one is on is among them. */
  inside?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const root = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = () => {
      if (root.current) root.current.open = false;
    };
    const away = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !root.current?.open) return;
      close();
      root.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", escape);
    addEventListener("popstate", close);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", escape);
      removeEventListener("popstate", close);
    };
  }, []);
  return (
    // It may be open already when React arrives.
    <details
      className={`flyout ${className}`}
      name="flyout"
      ref={root}
      suppressHydrationWarning
    >
      <summary aria-label={name} data-inside={inside || undefined}>
        {label}
      </summary>
      <div
        className="flyout-list"
        onClick={(e) => {
          if ((e.target as Element).closest("a")) root.current!.open = false;
        }}
      >
        {children}
      </div>
    </details>
  );
}

/** The same menu in the sheet of a small screen. */
export function Nav({ groups }: { groups: NavGroup[] }) {
  const current = useCurrent(groups);
  return (
    <nav className="nav" aria-label="Main">
      {groups.map((g) => (
        <div key={g.title}>
          <h2>{g.title}</h2>
          {g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={i.href === current ? "page" : undefined}
            >
              {i.href === current && <span className="sun" />}
              {i.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

/** Problems, contests, people, the forum and the docs, from every page. */
export function SearchBox() {
  return (
    <Form action="/search" role="search" className="search">
      <Search aria-hidden />
      <input
        type="search"
        name="q"
        className="input"
        placeholder="Search"
        aria-label="Search PandAI"
        autoComplete="off"
        maxLength={100}
        required
      />
    </Form>
  );
}

/** The menu on small screens: a sheet from the right. */
export function MenuSheet({ children }: { children: React.ReactNode }) {
  const sheet = useRef<HTMLDialogElement>(null);
  const close = () => sheet.current?.close();
  // The browser's Back button changes the page under an open menu.
  useEffect(() => {
    addEventListener("popstate", close);
    return () => removeEventListener("popstate", close);
  }, []);
  return (
    <>
      <button
        type="button"
        className="button icon menu-button"
        aria-label="Menu"
        onClick={() => sheet.current?.showModal()}
      >
        <Menu aria-hidden />
      </button>
      <dialog
        ref={sheet}
        className="sheet"
        aria-label="Menu"
        onSubmit={close}
        onClick={(e) => {
          // The backdrop, or any link in the menu.
          if (
            e.target === e.currentTarget ||
            (e.target as Element).closest("a")
          )
            close();
        }}
      >
        <button
          type="button"
          className="button icon plain sheet-close"
          aria-label="Close the menu"
          onClick={close}
        >
          <X aria-hidden />
        </button>
        {children}
      </dialog>
    </>
  );
}

export function SignOut({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  const [, action, pending] = useActionState(signOut, undefined);
  return (
    <form action={action}>
      <button
        type="submit"
        className={className}
        disabled={pending}
        aria-label={children ? undefined : "Sign out"}
        title={children ? undefined : "Sign out"}
      >
        {children ?? <LogOut aria-hidden />}
      </button>
    </form>
  );
}
