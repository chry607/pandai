import { Check } from "lucide-react";
import Link from "next/link";
import { fmtScore, plural } from "@/lib/format";
import { MAX_PRACTICE, type Practice } from "@/lib/play";
import { DIFFICULTY } from "@/lib/syllabus";
import { Status } from "./status";
import { Track } from "./track";

const facts = (p: Practice) =>
  [
    p.difficulty && DIFFICULTY[p.difficulty],
    `${p.spec.metric}, ${p.spec.direction} is better`,
    p.spec.gpu && "GPU",
  ]
    .filter(Boolean)
    .join(", ");

/** How many got through it, or tried it where nothing marks it as done. */
export function crowd(p: Practice) {
  const people = Math.max(p.people, p.cleared_by);
  return people === 0
    ? "nobody tried it yet"
    : p.spec.interactive
      ? `${plural(people, "person", "people")} tried it`
      : `${p.cleared_by} of ${plural(people, "person", "people")} cleared it`;
}

export function PracticeHead({ setter = false }: { setter?: boolean }) {
  return (
    <thead>
      <tr>
        <th scope="col">Problem</th>
        <th scope="col" style={{ width: "28%" }}>
          Baseline to 100
        </th>
        <th scope="col" className="num">
          My best
        </th>
        <th scope="col" className="num">
          Runs
        </th>
        <th scope="col" className="num">
          Cleared by
        </th>
        {setter && <th scope="col">Students see it</th>}
      </tr>
    </thead>
  );
}

export function PracticeRow({
  p,
  setter = false,
}: {
  p: Practice;
  setter?: boolean;
}) {
  return (
    <tr>
      <td className="main-cell" data-m="main">
        <Link
          href={`/problems/${p.id}`}
          className="row-link"
          transitionTypes={["forward"]}
        >
          {p.title}
          {p.cleared && <Check className="cleared" aria-label="Cleared" />}
        </Link>
        <small>{facts(p)}</small>
      </td>
      <td data-m={p.points === null ? undefined : "wide"}>
        {p.spec.interactive ? (
          <span className="muted">No points: public data</span>
        ) : (
          <Track points={p.points} />
        )}
      </td>
      <td className="num" data-m="value">
        {fmtScore(p.best)}
      </td>
      <td className="num">
        {p.runs} of {MAX_PRACTICE}
      </td>
      <td className="num">
        {p.spec.interactive
          ? `${p.people} tried`
          : `${p.cleared_by} of ${Math.max(p.people, p.cleared_by)}`}
      </td>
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
  );
}

/** Problems to practise, one row each. The page of all of them adds filters. */
export function PracticeTable({
  rows,
  setter,
}: {
  rows: Practice[];
  setter?: boolean;
}) {
  return (
    <div className="table-box">
      <table className="table fold num">
        <PracticeHead setter={setter} />
        <tbody>
          {rows.map((p) => (
            <PracticeRow key={p.id} p={p} setter={setter} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
