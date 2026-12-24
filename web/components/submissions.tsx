import Link from "next/link";
import {
  fmtMinutes,
  fmtScore,
  fmtSeconds,
  fmtStamp,
  fmtTime,
} from "@/lib/format";
import { scoredThere, type Submission } from "@/lib/play";
import type { Mark } from "./clock";
import { Verdict, verdictTone, verdictWord } from "./status";

/** "1:07" into the contest, or the date outside one. */
export const when = (s: Submission) =>
  s.contest_start
    ? fmtMinutes((s.received_at.getTime() - s.contest_start.getTime()) / 60_000)
    : fmtStamp(s.received_at);

/** My submissions as marks on the contest's timeline. */
export const marks = (rows: Submission[]) =>
  rows.map((s): Mark => {
    const tone = verdictTone(s.verdict);
    const result =
      s.verdict === null
        ? "grading"
        : s.verdict === "OK"
          ? fmtScore(s.score)
          : verdictWord(s.verdict);
    return {
      at: s.received_at.toISOString(),
      href: `/submissions/${s.id}`,
      tone: tone === "quiet" ? undefined : tone,
      label: `${s.task_title}, ${fmtTime(s.received_at)}: ${result}`,
    };
  });

/**
 * Submissions, newest first. The columns depend on where the table sits: `who` for setters,
 * `problem` and `place` in lists that mix them.
 */
export function SubmissionsTable({
  rows,
  who = false,
  problem = false,
  place = false,
}: {
  rows: Submission[];
  who?: boolean;
  problem?: boolean;
  place?: boolean;
}) {
  const test = rows.some((r) => r.splits.test);
  return (
    <div className="table-box">
      <table className="table fold num">
        <thead>
          <tr>
            <th scope="col">Submitted</th>
            {problem && <th scope="col">Problem</th>}
            {who && <th scope="col">Who</th>}
            {place && <th scope="col">Where</th>}
            <th scope="col">Verdict</th>
            <th scope="col" className="num">
              Score
            </th>
            {test && (
              <th scope="col" className="num">
                Test
              </th>
            )}
            <th scope="col" className="num wide-only">
              Run time
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td data-m="main" className="nowrap">
                <Link
                  href={`/submissions/${s.id}`}
                  className="row-link"
                  transitionTypes={["forward"]}
                >
                  {place ? fmtStamp(s.received_at) : when(s)}
                </Link>
              </td>
              {problem && (
                <td data-m={who ? "wide" : "title"} className="main-cell">
                  {s.task_title}
                </td>
              )}
              {who && (
                <td data-m="title">
                  {s.team ? (
                    <>
                      {s.team}
                      <span className="sub">{s.who}</span>
                    </>
                  ) : (
                    <>
                      {s.who}
                      {s.real_name && (
                        <span className="sub">{s.real_name}</span>
                      )}
                    </>
                  )}
                </td>
              )}
              {place && (
                <td>
                  {s.contest_title ?? "Practice"}
                  {s.kind === "predictions" && (
                    <span className="sub">own computer</span>
                  )}
                </td>
              )}
              <td data-m="value">
                <Verdict s={s} />
                {s.selected && (
                  <span className="sub">
                    {s.auto_selected ? "final, picked by itself" : "final"}
                  </span>
                )}
              </td>
              <td className="num" data-m="score">
                {fmtScore(s.score)}
                {scoredThere(s) && <span className="sub">public data</span>}
              </td>
              {test && <td className="num">{fmtScore(s.splits.test?.raw)}</td>}
              <td className="num wide-only">
                {s.rounded && s.wall_s !== null && "≤ "}
                {fmtSeconds(s.wall_s)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The narrow list beside a problem: when, verdict, score. */
export function SubmissionList({
  rows,
  empty,
}: {
  rows: Submission[];
  empty: string;
}) {
  if (rows.length === 0) return <p className="muted small">{empty}</p>;
  return (
    <table className="table num">
      <thead>
        <tr>
          <th scope="col">Submitted</th>
          <th scope="col">Verdict</th>
          <th scope="col" className="num">
            Score
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((s) => (
          <tr key={s.id}>
            <td className="nowrap">
              <Link
                href={`/submissions/${s.id}`}
                className="row-link"
                transitionTypes={["forward"]}
              >
                {when(s)}
              </Link>
            </td>
            <td>
              <Verdict s={s} />
              {s.selected && (
                <span className="sub">
                  {s.auto_selected ? "final, picked by itself" : "final"}
                </span>
              )}
            </td>
            <td className="num">{fmtScore(s.score)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
