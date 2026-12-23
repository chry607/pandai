import Link from "next/link";
import { fmtScore } from "@/lib/format";
import { MAX_PRACTICE, type Practice } from "@/lib/play";
import { Status } from "./status";
import { Track } from "./track";

const hardware = (p: Practice) =>
  `${p.spec.metric}, ${p.spec.direction} is better${p.spec.gpu ? ", GPU" : ""}`;

/** The list and the dashboard both show practice as one row per problem. */
export function PracticeTable({
  rows,
  setter = false,
}: {
  rows: Practice[];
  setter?: boolean;
}) {
  return (
    <div className="table-box">
      <table className="table fold num">
        <thead>
          <tr>
            <th scope="col">Problem</th>
            <th scope="col" style={{ width: "30%" }}>
              Baseline to 100
            </th>
            <th scope="col" className="num">
              My best
            </th>
            <th scope="col" className="num">
              Runs
            </th>
            <th scope="col" className="num">
              People
            </th>
            {setter && <th scope="col">Students see it</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={p.id}>
              <td className="main-cell" data-m="main">
                <Link
                  href={`/problems/${p.id}`}
                  className="row-link"
                  transitionTypes={["forward"]}
                >
                  {p.title}
                </Link>
                <small>{hardware(p)}</small>
              </td>
              <td data-m={p.points === null ? undefined : "wide"}>
                {p.spec.interactive ? (
                  <span className="muted">Scored on your computer only</span>
                ) : (
                  <Track points={p.points} />
                )}
              </td>
              <td className="num" data-m="value">
                {fmtScore(p.best)}
              </td>
              <td className="num">
                {p.spec.interactive ? "–" : `${p.runs} of ${MAX_PRACTICE}`}
              </td>
              <td className="num">{p.spec.interactive ? "–" : p.people}</td>
              {setter && (
                <td>
                  {p.state === "open" ? (
                    <Status tone="ok">Open</Status>
                  ) : p.state === "contest" ? (
                    <Status tone="warn">In a contest</Status>
                  ) : (
                    <Status>Not yet</Status>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
