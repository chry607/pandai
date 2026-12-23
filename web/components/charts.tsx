/* Charts for the admin pages, in HTML and CSS: one colour for the data and the sun's for today, a
   few faint gridlines, round ticks, a tooltip on hover, and the numbers of every chart as a table. */
import type { CSSProperties, ReactNode } from "react";
import { fmtDay } from "@/lib/format";

const css = (v: Record<string, string | number>) => v as CSSProperties;

/** Round, even ticks (4 to 6) whose top is above max, so the tallest bar never touches the edge. */
export function niceTicks(max: number, whole: boolean): number[] {
  if (max <= 0) return whole ? [0, 1, 2, 3, 4] : [0, 0.25, 0.5, 0.75, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  if (whole) step = Math.max(1, Math.ceil(step));
  const count = Math.floor(max / step) + 1;
  return Array.from({ length: count + 1 }, (_, i) => +(i * step).toFixed(10));
}

/** One value per day, today last. Null: nothing is known about that day. */
export type Day = { day: string; value: number | null; tip?: string };

export function Days({
  data,
  format,
  whole = true,
  line = false,
  label,
}: {
  data: Day[];
  format: (v: number) => string;
  whole?: boolean;
  /** A level over time instead of amounts per day. */
  line?: boolean;
  /** What the chart shows, for the table and for screen readers. */
  label: string;
}) {
  const ticks = niceTicks(Math.max(0, ...data.map((d) => d.value ?? 0)), whole);
  const top = ticks[ticks.length - 1];
  const last = data.length - 1;
  const every = data.length <= 8 ? 1 : data.length <= 31 ? 7 : 14;
  return (
    <figure className="chart">
      <div className="chart-body" role="img" aria-label={label}>
        {ticks.map((t) => (
          <div key={t} className="chart-tick" style={css({ "--at": t / top })}>
            <span>{format(t)}</span>
          </div>
        ))}
        {line && <Path values={data.map((d) => d.value)} top={top} />}
        <div className="chart-days" data-line={line || undefined}>
          {data.map((d, i) => (
            <div
              key={d.day}
              style={css({
                "--v": (d.value ?? 0) / top,
                "--x": last > 0 ? i / last : 0,
              })}
            >
              {!line && <i />}
              {(last - i) % every === 0 && (
                <span className="chart-day">
                  {i === last ? "Today" : fmtDay(d.day)}
                </span>
              )}
              <span className="chart-tip">
                {d.tip ??
                  `${fmtDay(d.day)}: ${d.value === null ? "not measured" : format(d.value)}`}
              </span>
            </div>
          ))}
        </div>
      </div>
      <details className="chart-table">
        <summary>Show the numbers</summary>
        <table className="table num">
          <caption className="sr-only">{label}</caption>
          <tbody>
            {data
              .filter((d) => d.value !== null)
              .reverse()
              .map((d) => (
                <tr key={d.day}>
                  <th scope="row">{fmtDay(d.day)}</th>
                  <td className="num">{format(d.value ?? 0)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

/** The line, broken where days are missing. Each day sits in the middle of its column. */
function Path({ values, top }: { values: (number | null)[]; top: number }) {
  let d = "";
  let pen = "M";
  values.forEach((v, i) => {
    if (v === null) pen = "M";
    else {
      const x = ((i + 0.5) / values.length) * 1000;
      const y = 1000 - (v / top) * 1000;
      // The short extra step gives a day with no neighbours a visible mark.
      d += `${pen}${x.toFixed(1)},${y.toFixed(1)}h0.1`;
      pen = "L";
    }
  });
  return (
    <svg
      className="chart-line"
      viewBox="0 0 1000 1000"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path d={d} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** How much of a limit is used. `mark`: a point before the limit where something happens. */
export function Meter({
  used,
  limit,
  mark,
  format,
  label,
}: {
  used: number;
  limit: number;
  mark?: { at: number; label: string };
  format: (v: number) => string;
  label: string;
}) {
  const share = limit > 0 ? Math.min(1, used / limit) : 0;
  const end = mark?.at ?? limit;
  const tone = used >= end ? "bad" : used >= 0.8 * end ? "warn" : undefined;
  return (
    <div
      className="meter"
      data-tone={tone}
      style={css({ "--v": share, "--x": mark ? mark.at / limit : 0 })}
    >
      <div
        className="meter-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        aria-valuetext={`${format(used)} of ${format(limit)}`}
      >
        <i />
        {mark && <b />}
      </div>
      <div className="meter-ends num">
        <span>{label}</span>
        <span>
          {format(used)} of {format(limit)}
          {mark && `, ${mark.label}`}
        </span>
      </div>
    </div>
  );
}

/** A ranked list with a bar under each name. */
export function BarList({
  rows,
  empty,
}: {
  rows: { label: string; value: number; display: string; sub?: ReactNode }[];
  empty: string;
}) {
  if (rows.length === 0) return <p className="muted small">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return (
    <ul className="bars num">
      {rows.map((r) => (
        <li key={r.label} style={css({ "--v": r.value / max })}>
          <span>
            {r.label}
            {r.sub && <small>{r.sub}</small>}
          </span>
          <span>{r.display}</span>
          <i />
        </li>
      ))}
    </ul>
  );
}
