import { fmtDate, fmtLength, fmtStamp, fmtTime } from "@/lib/format";
import { type Contest, isFrozen, phase } from "@/lib/play";
import { Status } from "./status";

export function PhaseWord({ c }: { c: Contest }) {
  const at = phase(c);
  if (at === "running")
    return (
      <Status tone="ok" busy>
        {isFrozen(c) ? "Running, board frozen" : "Running"}
      </Status>
    );
  if (at === "upcoming") return <Status>Upcoming</Status>;
  if (at === "ended") return <Status tone="warn">Scoring the finals</Status>;
  return <Status>Final</Status>;
}

/** "3 problems, individual, rated, 3 h" */
export const shape = (c: Contest) =>
  `${c.problems === 1 ? "1 problem" : `${c.problems} problems`}, ${
    c.kind === "team"
      ? "teams of 3"
      : c.rated
        ? "individual, rated"
        : "individual"
  }, ${fmtLength(c.end_at.getTime() - c.start_at.getTime())}`;

/** When it happens, said the way that matters now. */
export function schedule(c: Contest) {
  const at = phase(c);
  if (at === "upcoming")
    return `Starts ${fmtDate(c.start_at)} at ${fmtTime(c.start_at)}.`;
  if (at === "running") return `Ends at ${fmtTime(c.end_at)}.`;
  return `Ended ${fmtStamp(c.end_at)}.`;
}
