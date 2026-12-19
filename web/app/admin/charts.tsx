// Charts for the admin screens, drawn in HTML and CSS (server components, no chart library):
// one hue on the data, 3-5 faint gridlines, round y ticks with the top tick above the maximum,
// square bars on the zero baseline, a tooltip on hover and keyboard focus, and a hidden table
// for screen readers.

export type Point = { key: string; label: string; value: number; tip: string };

/** Round, even y ticks (4-6 of them) whose top is at or above max. */
export function niceTicks(max: number, integer: boolean): number[] {
  if (max <= 0) return integer ? [0, 1, 2, 3, 4] : [0, 0.25, 0.5, 0.75, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  let step =
    [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  if (integer) step = Math.max(1, Math.ceil(step));
  // The top tick sits above the maximum, so the tallest mark never touches the plot's edge.
  const count = Math.floor(max / step) + 1;
  return Array.from({ length: count + 1 }, (_, i) => +(i * step).toFixed(10));
}

/** Columns over time. `labelEvery` picks which x labels show (always on one step). */
export function Columns({
  data,
  format,
  integer = true,
  height = 200,
  labelEvery = 1,
  caption,
}: {
  data: Point[];
  format: (v: number) => string;
  integer?: boolean;
  height?: number;
  labelEvery?: number;
  caption: string;
}) {
  const ticks = niceTicks(Math.max(0, ...data.map((d) => d.value)), integer);
  const top = ticks[ticks.length - 1];
  return (
    <figure
      className="chart"
      style={{ "--plot-h": `${height}px` } as React.CSSProperties}
    >
      <div className="chart-y" aria-hidden>
        {ticks
          .slice()
          .reverse()
          .map((t) => (
            <span key={t}>{format(t)}</span>
          ))}
      </div>
      <div className="chart-plot">
        <div className="chart-grid" aria-hidden>
          {ticks.map((t) => (
            <i key={t} style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
        </div>
        <div className="chart-cols">
          {data.map((d, i) => (
            <div
              className="chart-col"
              key={d.key}
              tabIndex={0}
              aria-label={d.tip}
            >
              <div
                className="chart-bar"
                style={{ height: `${(d.value / top) * 100}%` }}
              />
              <span className="chart-tip" role="tooltip">
                {d.tip}
              </span>
              <span className="chart-x" aria-hidden>
                {i % labelEvery === 0 ? d.label : ""}
              </span>
            </div>
          ))}
        </div>
      </div>
      <DataTable
        caption={caption}
        rows={data.map((d) => [d.label, format(d.value)])}
      />
    </figure>
  );
}

/** A level over time (one line, straight segments, no markers). Missing days are gaps. */
export function Line({
  data,
  format,
  height = 160,
  caption,
}: {
  data: (Point & { missing?: boolean })[];
  format: (v: number) => string;
  height?: number;
  caption: string;
}) {
  const present = data.filter((d) => !d.missing);
  const ticks = niceTicks(Math.max(0, ...present.map((d) => d.value)), false);
  const top = ticks[ticks.length - 1];
  const n = Math.max(1, data.length - 1);
  // Runs of consecutive present points become separate path segments.
  const segments: string[] = [];
  let current = "";
  data.forEach((d, i) => {
    if (d.missing) {
      if (current) segments.push(current);
      current = "";
      return;
    }
    const x = (i / n) * 1000;
    const y = 1000 - (d.value / top) * 1000;
    current += `${current ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`;
  });
  if (current) segments.push(current);
  return (
    <figure
      className="chart"
      style={{ "--plot-h": `${height}px` } as React.CSSProperties}
    >
      <div className="chart-y" aria-hidden>
        {ticks
          .slice()
          .reverse()
          .map((t) => (
            <span key={t}>{format(t)}</span>
          ))}
      </div>
      <div className="chart-plot">
        <div className="chart-grid" aria-hidden>
          {ticks.map((t) => (
            <i key={t} style={{ bottom: `${(t / top) * 100}%` }} />
          ))}
        </div>
        <svg
          className="chart-line"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          aria-hidden
        >
          {segments.map((s, i) => (
            <path key={i} d={s} vectorEffect="non-scaling-stroke" />
          ))}
          {/* A lone point between gaps would draw nothing: give it a short tick. */}
          {data.map((d, i) =>
            !d.missing &&
            (data[i - 1]?.missing ?? true) &&
            (data[i + 1]?.missing ?? true) ? (
              <path
                key={`p${i}`}
                d={`M${(i / n) * 1000},${1000 - (d.value / top) * 1000}h0.1`}
                vectorEffect="non-scaling-stroke"
                className="chart-dot"
              />
            ) : null,
          )}
        </svg>
        <div className="chart-cols chart-hover">
          {data.map((d) => (
            <div
              className="chart-col"
              key={d.key}
              tabIndex={d.missing ? -1 : 0}
              aria-label={d.tip}
            >
              {!d.missing && (
                <span className="chart-tip" role="tooltip">
                  {d.tip}
                </span>
              )}
            </div>
          ))}
        </div>
        <div className="chart-xrow" aria-hidden>
          <span>{data[0]?.label}</span>
          <span>{data[Math.floor(data.length / 2)]?.label}</span>
          <span>{data[data.length - 1]?.label}</span>
        </div>
      </div>
      <DataTable
        caption={caption}
        rows={present.map((d) => [d.label, format(d.value)])}
      />
    </figure>
  );
}

/** How much of a limit is used: a track as long as the limit, both ends labelled. */
export function Plan({
  used,
  limit,
  format,
  label,
}: {
  used: number;
  limit: number;
  format: (v: number) => string;
  label: string;
}) {
  const ratio = limit > 0 ? used / limit : 0;
  return (
    <div className="plan">
      <div
        className="plan-track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
        aria-valuetext={`${format(used)} of ${format(limit)}`}
      >
        <div
          className={`plan-fill${ratio > 1 ? " over" : ""}`}
          style={{ width: `${Math.min(1, ratio) * 100}%` }}
        />
      </div>
      <div className="plan-ends num">
        <span>{format(0)}</span>
        <span>{format(limit)}</span>
      </div>
    </div>
  );
}

/** A ranked list with a thin bar under each label; the top item's bar in the data hue. */
export function BarList({
  rows,
  empty,
}: {
  rows: { label: string; value: number; display: string; sub?: string }[];
  empty: string;
}) {
  if (rows.length === 0) return <p className="empty">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.value)) || 1;
  return (
    <ul className="barlist">
      {rows.map((r, i) => (
        <li key={r.label}>
          <span className="barlist-label" title={r.label}>
            {r.label}
            {r.sub && <small>{r.sub}</small>}
          </span>
          <span className="barlist-value num">{r.display}</span>
          <span
            className={`barlist-bar${i === 0 ? " lead" : ""}`}
            style={{ width: `${(r.value / max) * 100}%` }}
          />
        </li>
      ))}
    </ul>
  );
}

function DataTable({ caption, rows }: { caption: string; rows: string[][] }) {
  return (
    <table className="sr-only">
      <caption>{caption}</caption>
      <tbody>
        {rows.map((r) => (
          <tr key={r[0]}>
            <th scope="row">{r[0]}</th>
            <td>{r[1]}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
