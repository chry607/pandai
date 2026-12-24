import Link from "next/link";
import type { CSSProperties } from "react";
import { fmtDay, fmtShortDate, plural } from "@/lib/format";
import { type DayCount, dayAfter, type Rated, today } from "@/lib/profile";
import { fmtMove, rankOf, TITLES, titleOf } from "@/lib/rating";

const css = (v: Record<string, string | number>) => v as CSSProperties;

/** The rating after each contest, over the bands of the titles. The table below it has the numbers. */
export function RatingChart({ rows }: { rows: Rated[] }) {
  const values = [rows[0].before, ...rows.map((r) => r.after)];
  const low = Math.min(1400, Math.min(...values) - 50);
  const high = Math.max(1650, Math.max(...values) + 50);
  const y = (v: number) => (v - low) / (high - low);
  const x = (i: number) => i / rows.length;
  const line = values
    .map((v, i) => `${i ? "L" : "M"}${1000 * x(i)},${1000 * (1 - y(v))}`)
    .join("");
  return (
    <div className="rating-chart">
      {TITLES.map((t, i) => {
        const from = Math.max(low, t.from);
        const to = Math.min(high, TITLES[i + 1]?.from ?? Infinity);
        return (
          to > from && (
            <div
              key={t.name}
              className="rating-band"
              data-rank={rankOf(t.from)}
              style={css({ "--from": y(from), "--size": y(to) - y(from) })}
            >
              {/* A sliver has no room for its name. */}
              {to - from > 0.09 * (high - low) && <span>{t.name}</span>}
              {t.from > low && <b className="num">{t.from}</b>}
            </div>
          )
        );
      })}
      <div className="rating-plot">
        <svg
          className="chart-line"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          aria-hidden
        >
          <path d={line} vectorEffect="non-scaling-stroke" />
        </svg>
        {rows.map((r, i) => (
          <Link
            key={r.id}
            href={`/contests/${r.id}/leaderboard`}
            className="rating-dot"
            style={css({ "--x": x(i + 1), "--v": y(r.after) })}
            transitionTypes={["forward"]}
          >
            <span className="chart-tip num">
              {r.title}, {fmtShortDate(r.end_at)}: {r.after} (
              {fmtMove(r.after - r.before)}), {titleOf(r.after)}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

const WEEKS = 26;

/** Half a year of days, a column for each week from Monday on. The sun's colour, stronger for more. */
export function Activity({ days }: { days: DayCount[] }) {
  const now = today();
  const count = new Map(days.map((d) => [d.day, d.n]));
  // Monday of this week, then back.
  const monday = dayAfter(now, -((new Date(now).getUTCDay() + 6) % 7));
  const first = dayAfter(monday, -7 * (WEEKS - 1));
  const shown = Array.from({ length: 7 * WEEKS }, (_, i) => dayAfter(first, i));
  const active = days.filter((d) => d.day >= first);
  const total = active.reduce((sum, d) => sum + d.n, 0);
  const says = `${plural(total, "submission")} on ${plural(active.length, "day")} in the last ${WEEKS} weeks`;
  return (
    <figure className="activity">
      <div className="activity-box">
        <div className="activity-days" role="img" aria-label={says}>
          {shown.map((day, i) => {
            const n = count.get(day) ?? 0;
            return (
              <i
                key={day}
                data-n={
                  day > now ? "later" : n === 0 ? 0 : n < 3 ? 1 : n < 6 ? 2 : 3
                }
                data-tip={`${fmtDay(day)}: ${n || "none"}`}
                data-side={
                  i < 7 * 5 ? "right" : i >= 7 * 21 ? "left" : undefined
                }
              >
                {i % 7 === 0 && Number(day.slice(8)) <= 7 && (
                  <span>{fmtDay(day).split(" ")[0]}</span>
                )}
              </i>
            );
          })}
        </div>
      </div>
      <figcaption className="small muted num">{says}.</figcaption>
    </figure>
  );
}
