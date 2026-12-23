"use client";
import { LogOut, Menu, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useActionState, useEffect, useRef } from "react";
import { signOut } from "@/app/(app)/actions";

export type NavGroup = {
  title: string;
  items: { href: string; label: string }[];
};

/** The menu. The sun stands at the page you are on, and travels when you go elsewhere. */
export function Nav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  // The longest match: /setter/contests/3 belongs to /setter/contests, not to /setter.
  const current = groups
    .flatMap((g) => g.items)
    .filter((i) => path === i.href || path.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;
  // From here on the welcome page skips its opening: the sun just goes back to its place there.
  useEffect(() => {
    document.documentElement.dataset.inside = "";
  }, []);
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
              {i.href === current && (
                <span className="sun" style={{ viewTransitionName: "sun" }} />
              )}
              {i.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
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
        className="button icon"
        aria-label="Menu"
        onClick={() => sheet.current?.showModal()}
      >
        <Menu aria-hidden />
      </button>
      <dialog
        ref={sheet}
        className="sheet"
        aria-label="Menu"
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
  className: string;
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
