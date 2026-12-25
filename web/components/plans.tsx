import Link from "next/link";
import type { CSSProperties } from "react";
import { fmtShortDate, plural } from "@/lib/format";
import type { Plan } from "@/lib/plans";

/** "Due Dec 28", and whether that day is over. */
export const due = (p: Plan) =>
  p.due_at &&
  `${p.due_at < new Date() ? "Was due" : "Due"} ${fmtShortDate(p.due_at)}`;

export function Progress({ p }: { p: Plan }) {
  const of = p.problems.length;
  return (
    <span className="progress" style={{ display: "block" }}>
      <i style={{ "--v": of ? p.done / of : 0 } as CSSProperties} />
    </span>
  );
}

export function PlanTable({ rows }: { rows: Plan[] }) {
  return (
    <table className="table fold num">
      <thead>
        <tr>
          <th scope="col">Plan</th>
          <th scope="col" style={{ width: "30%" }}>
            My progress
          </th>
          <th scope="col" className="num">
            Done
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.id}>
            <td className="main-cell" data-m="main">
              <Link
                href={`/plans/${p.id}`}
                className="row-link"
                transitionTypes={["forward"]}
              >
                {p.title}
              </Link>
              <small>
                {[
                  due(p),
                  p.closed > 0 && `${plural(p.closed, "problem")} not open yet`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </small>
            </td>
            <td data-m="wide">
              <Progress p={p} />
            </td>
            <td className="num" data-m="value">
              {p.done} of {p.problems.length}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
