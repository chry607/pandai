import Link from "next/link";
import { type ReactNode, Suspense, ViewTransition } from "react";

/* The frame every page is made of. */

const MOVES = { forward: "forward", back: "back", default: "swap" };

/**
 * A page's content. It crossfades between sections, and slides when a link says the reader goes
 * deeper (transitionTypes={["forward"]}) or back. The styles are in app/styles/motion.css.
 */
export function Page({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={MOVES} exit={MOVES} default="none">
      <div className="page">{children}</div>
    </ViewTransition>
  );
}

/** Content that waits for data: the page's shape in grey bars, then the content. */
export function Waiting({
  children,
  fallback = <Bones />,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  return (
    <Suspense fallback={fallback}>
      <ViewTransition enter="swap" default="none">
        <div className="stack" style={{ gap: 40 }}>
          {children}
        </div>
      </ViewTransition>
    </Suspense>
  );
}

export function Bones({ head = false }: { head?: boolean }) {
  return (
    <div className="stack" style={{ gap: 40 }} aria-busy="true">
      <span className="sr-only">Loading</span>
      {head && (
        <div className="bones" aria-hidden>
          <i style={{ width: "min(22rem, 70%)", height: 34 }} />
          <i style={{ width: "min(30rem, 90%)" }} />
        </div>
      )}
      <div className="bones" aria-hidden>
        <i className="tall" />
        <i style={{ width: "92%" }} />
        <i style={{ width: "78%" }} />
        <i style={{ width: "85%" }} />
      </div>
    </div>
  );
}

export function Head({
  title,
  children,
  back,
  actions,
}: {
  title: ReactNode;
  /** One line under the title. */
  children?: ReactNode;
  back?: { href: string; label: string };
  actions?: ReactNode;
}) {
  return (
    <header className="head">
      <div>
        {back && (
          <Link href={back.href} className="crumb" transitionTypes={["back"]}>
            {back.label}
          </Link>
        )}
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {actions && <div className="head-actions">{actions}</div>}
    </header>
  );
}

export function Section({
  title,
  meta,
  panel = false,
  id,
  children,
}: {
  title: string;
  meta?: ReactNode;
  panel?: boolean;
  id?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={panel ? "section panel" : "section"}
      aria-label={title}
      id={id}
    >
      <div className="section-head">
        <h2>{title}</h2>
        {meta && <div className="meta">{meta}</div>}
      </div>
      {children}
    </section>
  );
}

/** Label and value pairs; empty values are left out. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="facts num">
      {items
        .filter(([, v]) => v !== null && v !== undefined && v !== false)
        .map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
    </dl>
  );
}

export type Figure = {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  lead?: boolean;
};
/** The page's headline numbers, as type. */
export function Figures({ items }: { items: Figure[] }) {
  return (
    <dl className="figures">
      {items.map((f) => (
        <div key={f.label} className={f.lead ? "figure lead" : "figure"}>
          <dt>{f.label}</dt>
          <dd className="value">{f.value}</dd>
          {f.sub && <dd className="sub">{f.sub}</dd>}
        </div>
      ))}
    </dl>
  );
}
