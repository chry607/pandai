import type { ReactNode } from "react";
import type { Submission } from "@/lib/play";

export type Tone = "ok" | "bad" | "warn" | "quiet";

/** A state as a word with its colour; the colour never says it alone. */
export function Status({
  tone = "quiet",
  busy = false,
  children,
}: {
  tone?: Tone;
  busy?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="status" data-tone={tone} data-busy={busy || undefined}>
      {children}
    </span>
  );
}

/** The judge's verdicts (grader/verdicts.py) in words. */
const WORDS: Record<string, string> = {
  OK: "OK",
  PE: "Wrong output format",
  RE: "Runtime error",
  TLE: "Out of time",
  MLE: "Out of memory",
  Crash: "Judge failed",
};
export const verdictWord = (v: string | null) => (v && WORDS[v]) ?? v ?? "–";
export const verdictTone = (v: string | null): Tone =>
  v === "OK" ? "ok" : v === "Crash" ? "warn" : v ? "bad" : "quiet";

export function Verdict({ s }: { s: Pick<Submission, "status" | "verdict"> }) {
  if (s.status === "queued") return <Status>Waiting</Status>;
  if (s.status === "running") return <Status busy>Grading</Status>;
  return (
    <Status tone={verdictTone(s.verdict)}>{verdictWord(s.verdict)}</Status>
  );
}
