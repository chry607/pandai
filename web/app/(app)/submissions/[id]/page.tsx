import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { Elapsed } from "@/components/clock";
import { Confetti } from "@/components/motion";
import { Bones, Facts, Head, Page, Section, Waiting } from "@/components/page";
import { WaitFor } from "@/components/refresh";
import { Status, Verdict, verdictTone, verdictWord } from "@/components/status";
import { Track } from "@/components/track";
import { fmtMinutes, fmtScore, fmtSeconds, fmtStamp } from "@/lib/format";
import {
  pointsOf,
  scoredThere,
  type Split,
  SPLITS,
  type Submission,
  submission,
} from "@/lib/play";
import { requireUser } from "@/lib/user";
import { checkSubmission, rejudge } from "../../actions";

type Props = PageProps<"/submissions/[id]">;

export const metadata: Metadata = { title: "Submission" };

export default function SubmissionPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <SubmissionView {...props} />
      </Waiting>
    </Page>
  );
}

async function SubmissionView({ params }: Props) {
  const me = await requireUser();
  const s = await submission(me, (await params).id);
  if (!s) notFound();
  const points = await pointsOf(me, s);
  const others = s.user_id !== String(me.id);
  const local = scoredThere(s);
  return (
    <>
      <Head
        title={s.task_title}
        back={
          s.contest_id
            ? {
                href: `/contests/${s.contest_id}?p=${s.task_id}`,
                label: s.contest_title ?? "Contest",
              }
            : { href: `/problems/${s.task_id}`, label: "Back to the problem" }
        }
        actions={
          <>
            {/* What a student's computer scored, the judge has nothing to score with. */}
            {me.isSetter && s.status === "done" && !local && (
              <ActionButton
                action={rejudge.bind(null, s.id)}
                label="Judge it again"
                busy="Sending…"
                confirm={
                  s.kind === "run"
                    ? "Judge this file again? Its result is replaced, and a final contest is scored again."
                    : "Score these outputs again? The result is replaced."
                }
              />
            )}
            <a href={`/submissions/${s.id}/file`} className="button">
              Download{" "}
              {s.kind === "run" || local
                ? s.filename
                : "the file and its outputs"}
            </a>
          </>
        }
      >
        {s.kind === "run"
          ? "Submitted"
          : `Run on ${others ? "their" : "your"} own computer`}{" "}
        {fmtStamp(s.received_at)}
        {s.contest_start &&
          `, ${fmtMinutes((s.received_at.getTime() - s.contest_start.getTime()) / 60_000)} into the contest`}
        {s.team ? `, by ${s.who} for ${s.team}` : others && `, by ${s.who}`}.
      </Head>
      {s.status === "done" ? (
        <Result s={s} points={points} />
      ) : (
        <Pending s={s} />
      )}
    </>
  );
}

function Pending({ s }: { s: Submission }) {
  return (
    <section className="panel result" aria-label="Progress">
      <WaitFor id={s.id} status={s.status} ask={checkSubmission} />
      <p className="verdict-word" role="status">
        <Verdict s={s} />
      </p>
      {s.status === "running" ? (
        <Elapsed
          since={s.received_at.toISOString()}
          now={new Date().toISOString()}
          limit={s.spec.time_limit_s}
        />
      ) : (
        <p className="lede">
          The judge is at its limit right now. Your place is kept, with the time
          you submitted, and grading starts by itself.
        </p>
      )}
      <p className="muted small">
        This page shows the result by itself. You can leave it: the result is
        also under Submissions.
      </p>
    </section>
  );
}

function Result({ s, points }: { s: Submission; points: number | null }) {
  const v = s.splits.validation;
  const up = s.rounded ? "Up to " : "";
  return (
    <>
      <section className="panel result" aria-label="Result">
        <div className="result-top">
          <div>
            <p className="verdict-word">
              <Verdict s={s} />
              {s.verdict === "OK" && <Confetti id={s.id} />}
            </p>
            {s.score !== null && (
              <>
                <p className="score" style={{ marginTop: 18 }}>
                  {fmtScore(s.score)}
                </p>
                <p className="muted" style={{ marginTop: 10 }}>
                  {s.spec.metric} on{" "}
                  {scoredThere(s) ? "the public data" : "validation"},{" "}
                  {s.spec.direction} is better
                  {scoredThere(s) && (
                    <>
                      .<br />
                      Scored on that computer, not by the judge.
                    </>
                  )}
                </p>
              </>
            )}
          </div>
          <Facts
            items={[
              ["Run time", s.wall_s !== null && up + fmtSeconds(s.wall_s)],
              [
                "Memory",
                s.peak_mb !== null && `${up}${Math.round(s.peak_mb)} MB`,
              ],
              ["Problem version", s.version],
              [
                "Final",
                s.contest_id !== null &&
                  (s.selected
                    ? s.auto_selected
                      ? "Yes, picked by itself"
                      : "Yes"
                    : "No"),
              ],
              ["Counts", !s.counted && "No: the judge failed, not your code"],
            ]}
          />
        </div>
        {points !== null && (
          <div>
            <Track points={points} big />
            <div className="track-ends num">
              <span>Baseline {fmtScore(s.baseline.validation)}</span>
              <span>
                <strong style={{ color: "var(--ink)" }}>
                  {points.toFixed(1)}
                </strong>{" "}
                of 100 points
              </span>
            </div>
          </div>
        )}
      </section>
      {(s.error || s.traceback) && (
        <Section title="What went wrong">
          <div className="stack" style={{ gap: 14 }}>
            {s.error && <p className="error-text">{s.error}</p>}
            {s.traceback && (
              <pre className="trace" tabIndex={0} aria-label="Traceback">
                {s.traceback}
              </pre>
            )}
          </div>
        </Section>
      )}
      {/* A run that broke off was never scored, on any stage. */}
      {v && (
        <Section title="Stage by stage">
          <ol className="stages">
            {SPLITS.map((split) => (
              <Stage key={split} s={s} split={split} />
            ))}
          </ol>
        </Section>
      )}
    </>
  );
}

const STAGE: Record<Split, { name: string; what: string }> = {
  prevalidation: {
    name: "Pre-validation",
    what: "A small sample that catches errors early. Its errors are shown in full.",
  },
  validation: {
    name: "Validation",
    what: "Hidden inputs with a public score. It ranks the contest while it runs.",
  },
  test: {
    name: "Test",
    what: "Hidden inputs that decide the final ranking.",
  },
};

function Stage({ s, split }: { s: Submission; split: Split }) {
  const r = s.splits[split];
  const { name, what } = STAGE[split];
  const secret = split === "test" && !r && !s.test_shown;
  return (
    <li className="panel">
      <h3>{name}</h3>
      <p>
        {r ? (
          <Status tone={verdictTone(r.verdict)}>
            {verdictWord(r.verdict)}
          </Status>
        ) : (
          <Status>{secret ? "Hidden" : "Not run"}</Status>
        )}
      </p>
      <p className="stage-score num">
        {r?.raw == null ? <span className="dash">–</span> : fmtScore(r.raw)}
      </p>
      <p className="muted small">
        {secret
          ? s.spec.test_visibility === "hidden"
            ? "Test scores of this problem are never shown."
            : "Shown once a contest with this problem is final."
          : what}
      </p>
    </li>
  );
}
