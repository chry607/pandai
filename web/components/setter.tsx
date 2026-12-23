import type { BySplit, JobStatus, Problem } from "@/app/(app)/setter/data";
import { fmtScore } from "@/lib/format";
import { SPLITS } from "@/lib/play";
import { Status, type Tone } from "./status";

const JOB: Record<JobStatus, [string, Tone]> = {
  uploading: ["Upload not finished", "quiet"],
  running: ["Publishing", "quiet"],
  published: ["Published", "ok"],
  rejected: ["Rejected", "bad"],
  failed: ["The platform failed", "warn"],
};
export function JobWord({ status }: { status: JobStatus }) {
  const [word, tone] = JOB[status];
  return (
    <Status tone={tone} busy={status === "running"}>
      {word}
    </Status>
  );
}

/** Who can see a problem now, and what it can still be used for. */
export function ProblemWord({ p }: { p: Problem }) {
  if (p.contest) return <Status tone="warn">In {p.contest}</Status>;
  if (p.open_at) return <Status tone="ok">Open for practice</Status>;
  return (
    <Status>
      {p.spec?.interactive ? "Not open, practice only" : "Kept for a contest"}
    </Status>
  );
}

/** What 0 and 100 points stand for: the baseline's and the reference's score on each split. */
export function Scale({ min, sc }: { min: BySplit; sc: BySplit }) {
  return (
    <table className="table num">
      <thead>
        <tr>
          <th scope="col">Split</th>
          <th scope="col" className="num">
            Baseline
          </th>
          <th scope="col" className="num">
            Reference
          </th>
        </tr>
      </thead>
      <tbody>
        {SPLITS.map((s) => (
          <tr key={s}>
            <td>{s}</td>
            <td className="num">{fmtScore(min[s])}</td>
            <td className="num">{fmtScore(sc[s])}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
