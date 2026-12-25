import { Suspense } from "react";
import { fmtScore, fmtSeconds } from "@/lib/format";
import type { Problem } from "@/lib/play";
import { PackageDocs } from "./package-docs";
import { Bones, Facts, Section } from "./page";
import { Statement } from "./statement";

const TEST = {
  hidden: "never shown",
  after_submission: "shown with each result",
  after_date: "shown after its contest",
} as const;

/** What a student needs to know before writing a line: the metric, the limits, the baseline. */
export function ProblemFacts({ p }: { p: Problem }) {
  const s = p.spec;
  return (
    <Section title="Limits and scoring">
      <Facts
        items={[
          ["Metric", `${s.metric}, ${s.direction} is better`],
          ["Baseline", fmtScore(p.baseline.validation)],
          ["Hardware", s.gpu ? "T4 GPU" : "CPU"],
          ["Time limit", fmtSeconds(s.time_limit_s)],
          [
            "The reference took",
            p.reference_s !== null && fmtSeconds(p.reference_s),
          ],
          ["File", `${s.entry}, up to ${s.size_limit_mb} MB`],
          ["Test scores", TEST[s.test_visibility]],
        ]}
      />
    </Section>
  );
}

/** The statement on the left, with `below` under it; what to do about it on the right. */
export function ProblemBody({
  p,
  title,
  children,
  below,
}: {
  p: Problem;
  title?: string;
  children: React.ReactNode;
  below?: React.ReactNode;
}) {
  return (
    <div className="split">
      <section aria-label="Statement">
        {title && (
          <h2 className="title" style={{ marginBottom: 18 }}>
            {title}
          </h2>
        )}
        <Suspense fallback={<Bones />}>
          <Statement p={p} />
        </Suspense>
      </section>
      <aside
        className="stack"
        aria-label="Package docs, submitting and results"
      >
        <PackageDocs />
        {children}
        <ProblemFacts p={p} />
      </aside>
      {below && (
        <div className="stack below" style={{ gap: 40 }}>
          {below}
        </div>
      )}
    </div>
  );
}
