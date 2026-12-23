"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { type Done, saveFinals } from "@/app/(app)/actions";
import type { Submission } from "@/lib/play";
import { Label, Tick } from "./motion";
import { Verdict } from "./status";

export type Pickable = Pick<
  Submission,
  "id" | "status" | "verdict" | "counted" | "selected"
> & {
  at: string; // time into the contest
  score: string;
  by: string | null; // a teammate
};

/** My submissions during a contest; up to two of them are the finals. */
export function Finals({
  contestId,
  taskId,
  rows,
}: {
  contestId: string;
  taskId: string;
  rows: Pickable[];
}) {
  const saved = rows.filter((r) => r.selected).map((r) => r.id);
  const [picked, setPicked] = useState<string[]>(saved);
  const [result, setResult] = useState<Done | null>(null);
  const [pending, start] = useTransition();
  const changed =
    picked.length !== saved.length || picked.some((id) => !saved.includes(id));

  if (rows.length === 0)
    return (
      <p className="muted small">
        Nothing yet. Your submissions show here, and you pick two of them as
        finals.
      </p>
    );

  function toggle(id: string) {
    setResult(null);
    // A third pick takes the place of the older one.
    setPicked((p) =>
      p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2),
    );
  }

  return (
    <form
      className="stack"
      style={{ gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        start(async () =>
          setResult(await saveFinals(contestId, taskId, picked)),
        );
      }}
    >
      <table className="table num">
        <thead>
          <tr>
            <th scope="col">Final</th>
            <th scope="col">At</th>
            <th scope="col">Verdict</th>
            <th scope="col" className="num">
              Score
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>
                <input
                  type="checkbox"
                  aria-label={`Final: the submission at ${r.at}`}
                  checked={picked.includes(r.id)}
                  disabled={!r.counted || pending}
                  onChange={() => toggle(r.id)}
                />
              </td>
              <td>
                <Link
                  href={`/submissions/${r.id}`}
                  className="link"
                  transitionTypes={["forward"]}
                >
                  {r.at}
                </Link>
                {r.by && <span className="sub">{r.by}</span>}
              </td>
              <td>
                <Verdict s={r} />
              </td>
              <td className="num">{r.score}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row between">
        <button
          type="submit"
          className="button small"
          disabled={!changed || pending}
        >
          <Label
            text={pending ? "Saving…" : "Save finals"}
            options={["Saving…", "Save finals"]}
          />
        </button>
        <span role="status" className="small">
          {result?.ok && !changed && (
            <span className="ok-text arrive">
              <Tick />
              Saved
            </span>
          )}
          {result?.ok === false && (
            <span className="error-text">{result.error}</span>
          )}
        </span>
      </div>
      <p className="muted small">
        Only finals are scored on the hidden test data. If you pick fewer than
        two, your best validation scores fill the rest.
      </p>
    </form>
  );
}
