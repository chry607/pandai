"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { fmtTime } from "@/lib/format";
import { skyColor, slabs } from "@/lib/sky";
import { Digits } from "./motion";

/**
 * The server's time, ticking. A computer's own clock may be minutes off, and a contest ends when
 * the server says so. The first render shows the server's instant, so it matches the HTML.
 */
export function useServerNow(server: string, every = 1000) {
  const start = Date.parse(server);
  const [now, setNow] = useState(start);
  const skew = useRef({ start: 0, ms: 0 });
  useEffect(() => {
    // Measured once per server time: a page kept in the background comes back with the right time.
    if (skew.current.start !== start)
      skew.current = { start, ms: start - Date.now() };
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const t = Date.now() + skew.current.ms;
      setNow(t);
      timer = setTimeout(tick, every - (t % every) + 10);
    };
    tick();
    return () => clearTimeout(timer);
  }, [start, every]);
  return now;
}

const pad = (n: number) => String(n).padStart(2, "0");
export function timeLeft(ms: number, seconds = true) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d} d ${h} h`;
  if (!seconds) return h > 0 ? `${h} h ${pad(m)} min` : `${m} min`;
  return `${h}:${pad(m)}:${pad(s % 60)}`;
}

/** Counts down to `to`, then reloads the page's data: the contest has opened or closed. */
export function Clock({
  to,
  now: server,
  label,
  size = "",
}: {
  to: string;
  now: string;
  label: string;
  size?: "" | "mid";
}) {
  const router = useRouter();
  const now = useServerNow(server);
  const left = Date.parse(to) - now;
  const over = left <= 0;
  useEffect(() => {
    if (!over) return;
    const t = setTimeout(() => router.refresh(), 1500);
    return () => clearTimeout(t);
  }, [over, router]);
  return (
    <div role="timer" aria-label={`${label}: ${timeLeft(left, false)}`}>
      <div className={`clock ${size}`} aria-hidden>
        <Digits value={timeLeft(left)} />
      </div>
      <div className="clock-label" aria-hidden>
        {label}
      </div>
    </div>
  );
}

/** "42 min left", for small places; changes by the minute. */
export function TimeLeft({ to, now: server }: { to: string; now: string }) {
  const now = useServerNow(server, 60_000);
  return (
    <span className="num nowrap">{timeLeft(Date.parse(to) - now, false)}</span>
  );
}

export type Mark = {
  at: string;
  label: string;
  href: string;
  tone?: "ok" | "bad" | "warn";
};
const TONE = { ok: "var(--ok)", bad: "var(--bad)", warn: "var(--warn)" };

/**
 * A contest's time as the evening sky: what has passed is lit, the sun stands at now, a white line
 * at the freeze, and a square for each of my submissions.
 */
export function Sky({
  start,
  end,
  freeze = null,
  now: server,
  marks = [],
  mini = false,
}: {
  start: string;
  end: string;
  freeze?: string | null;
  now: string;
  marks?: Mark[];
  mini?: boolean;
}) {
  const now = useServerNow(server, mini ? 60_000 : 1000);
  const [hover, setHover] = useState<number | null>(null);
  const [a, b] = [Date.parse(start), Date.parse(end)];
  const at = Math.min(1, Math.max(0, (now - a) / (b - a)));
  const on = now >= a && now < b;
  const x = (t: number) =>
    `${(100 * Math.min(1, Math.max(0, (t - a) / (b - a)))).toFixed(3)}%`;
  const n = slabs(b - a, mini ? 24 : 72);
  const row = Array.from({ length: n }, (_, i) => (
    <i
      key={i}
      style={{ "--c": skyColor(i / (n - 1)) } as React.CSSProperties}
    />
  ));
  const time = (t: string | number) => fmtTime(new Date(t));
  const bar = (
    <div
      className="sky-bar"
      onPointerMove={
        mini
          ? undefined
          : (e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setHover(a + ((e.clientX - r.left) / r.width) * (b - a));
            }
      }
      onPointerLeave={mini ? undefined : () => setHover(null)}
    >
      <div className="sky-slabs dim">{row}</div>
      <div className="sky-slabs lit">{row}</div>
      {on && (
        <div className="run">
          <span className="sun" />
        </div>
      )}
      {freeze && !mini && (
        <span
          className="sky-freeze"
          style={{ "--x": x(Date.parse(freeze)) } as React.CSSProperties}
        />
      )}
      {hover !== null && (
        <span
          className="sky-hover num"
          style={{ "--x": x(hover) } as React.CSSProperties}
        >
          {time(hover)}
        </span>
      )}
    </div>
  );
  const style = { "--at": `${(at * 100).toFixed(3)}%` } as React.CSSProperties;
  if (mini)
    return (
      <div className="sky mini" style={style} aria-hidden>
        {bar}
      </div>
    );
  return (
    <div className="sky" style={style}>
      <p className="sr-only">
        From {time(start)} to {time(end)}
        {freeze && `, leaderboard freeze at ${time(freeze)}`}
        {on && `. ${Math.round(at * 100)}% of the time has passed`}.
      </p>
      {marks.length > 0 && (
        <div className="sky-marks">
          {marks.map((m) => (
            <a
              key={m.href}
              href={m.href}
              title={m.label}
              aria-label={m.label}
              style={
                {
                  "--x": x(Date.parse(m.at)),
                  "--tone": m.tone && TONE[m.tone],
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      )}
      <div aria-hidden>
        {bar}
        <div className="sky-times num">
          <span>{time(start)}</span>
          {freeze && (
            <span
              className="at-freeze"
              style={{ "--x": x(Date.parse(freeze)) } as React.CSSProperties}
            >
              Freeze {time(freeze)}
            </span>
          )}
          <span>{time(end)}</span>
        </div>
      </div>
    </div>
  );
}

/** How long the judge has been at it, against the problem's time limit. */
export function Elapsed({
  since,
  now: server,
  limit,
}: {
  since: string;
  now: string;
  limit: number;
}) {
  const now = useServerNow(server);
  const s = Math.max(0, (now - Date.parse(since)) / 1000);
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div
        className="progress"
        style={{ "--v": Math.min(1, s / limit) } as React.CSSProperties}
      >
        <i />
      </div>
      <p className="muted small num">
        {timeLeft(s * 1000)} so far. The limit for the run is{" "}
        {timeLeft(limit * 1000, false)}; starting the machine takes about a
        minute more.
      </p>
    </div>
  );
}
