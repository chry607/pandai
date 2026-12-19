import type { ReactNode } from "react";

/** The final layout with blocks where the data will land, so nothing jumps. */
export function Loading({ title }: { title: string }) {
  return (
    <>
      <div className="title-row">
        <div>
          <h1>{title}</h1>
          <p>Loading…</p>
        </div>
      </div>
      <div className="grid">
        <div className="skeleton span-12" />
        <div className="skeleton tall span-8" />
        <div className="skeleton tall span-4" />
      </div>
    </>
  );
}

export function TitleRow({
  title,
  line,
  children,
}: {
  title: string;
  line: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="title-row">
      <div>
        <h1>{title}</h1>
        <p>{line}</p>
      </div>
      {children && <div className="title-actions">{children}</div>}
    </div>
  );
}

export type Figure = {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  lead?: boolean;
};

/** The page's headline numbers, unboxed; the lead one is set larger. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <div className="figures span-12">
      {items.map((k) => (
        <div className={`figure${k.lead ? " figure-lead" : ""}`} key={k.label}>
          <div className="figure-label">{k.label}</div>
          <div className="figure-value num">
            {k.value}
            {k.unit && <small>{k.unit}</small>}
          </div>
          {k.sub && <div className="figure-sub">{k.sub}</div>}
        </div>
      ))}
    </div>
  );
}

export function Section({
  title,
  meta,
  className = "",
  id,
  children,
}: {
  title: string;
  meta?: ReactNode;
  className?: string;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section className={`section ${className}`} aria-label={title} id={id}>
      <div className="section-head">
        <h2>{title}</h2>
        {meta && <span className="meta">{meta}</span>}
      </div>
      {children}
    </section>
  );
}

/** A state shown as a word in a colour. */
export function Status({
  tone = "quiet",
  children,
}: {
  tone?: "ok" | "bad" | "warn" | "quiet";
  children: ReactNode;
}) {
  return (
    <span className="status" data-tone={tone}>
      {children}
    </span>
  );
}

/** Ranges offered on screens that take ?days=. */
export const RANGES = [7, 30, 90] as const;
export function parseDays(value: string | string[] | undefined, fallback = 30) {
  const n = Number(Array.isArray(value) ? value[0] : value);
  return (RANGES as readonly number[]).includes(n) ? n : fallback;
}
export function RangePicker({ days, path }: { days: number; path: string }) {
  return (
    <nav className="switch" aria-label="Range">
      {RANGES.map((d) => (
        <a
          key={d}
          href={`${path}?days=${d}`}
          aria-current={d === days ? "true" : undefined}
        >
          {d} days
        </a>
      ))}
    </nav>
  );
}
