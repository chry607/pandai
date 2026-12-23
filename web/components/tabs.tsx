"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

/** Pages of one thing, or the filters of one list. The sun moves to the open one. */
export function Tabs({
  label,
  items,
  current,
}: {
  label: string;
  items: { href: string; label: string; count?: number }[];
  /** The open item's href, when the path alone doesn't tell (filters). */
  current?: string;
}) {
  const pathname = usePathname();
  const path = current ?? pathname;
  return (
    <nav className="tabs" aria-label={label}>
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          aria-current={i.href === path ? "page" : undefined}
        >
          {i.href === path && (
            <span className="sun" style={{ viewTransitionName: "tab-sun" }} />
          )}
          {i.label}
          {i.count !== undefined && i.count > 0 && (
            <span className="muted num">{i.count}</span>
          )}
        </Link>
      ))}
    </nav>
  );
}
