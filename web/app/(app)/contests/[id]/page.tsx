import Link from "next/link";
import { notFound } from "next/navigation";
import { ViewTransition } from "react";
import { Finals } from "@/components/finals";
import { Colab } from "@/components/colab";
import { Command } from "@/components/motion";
import { PackageDocs } from "@/components/package-docs";
import { Facts, Section } from "@/components/page";
import { ProblemBody } from "@/components/problem";
import { ProblemPicker } from "@/components/running";
import { SubmissionList, when } from "@/components/submissions";
import { SubmitForm } from "@/components/submit-form";
import { Tab } from "@/components/tab";
import { ThreadList } from "@/components/threads";
import { Who } from "@/components/who";
import { fmtScore, fmtStamp, fmtTime } from "@/lib/format";
import { threads } from "@/lib/forum";
import { entrants } from "@/lib/people";
import {
  type Contest,
  contest,
  contestProblems,
  type Entry,
  entry,
  isOn,
  phase,
  replay,
  sentIn,
  submissions,
} from "@/lib/play";
import { requireUser, type User } from "@/lib/user";

type Props = PageProps<"/contests/[id]">;

export default function ContestPage(props: Props) {
  return (
    <Tab>
      <Arena {...props} />
    </Tab>
  );
}

async function Arena({ params, searchParams }: Props) {
  const me = await requireUser();
  const c = await contest((await params).id);
  if (!c) notFound();
  const at = phase(c);
  const who = await entry(me, c);
  if (at === "upcoming" && !me.isSetter)
    return <Before me={me} c={c} who={who} />;

  const last = at === "final" ? await replay(me, c) : undefined;
  const mock = isOn(last) ? last : undefined;
  const problems = await contestProblems(me, c, mock);
  const sp = await searchParams;
  const p = problems.find((x) => x.id === sp.p) ?? problems[0];
  if (!p)
    return (
      <p className="empty">
        <strong>This contest has no problems yet.</strong>
        They show here once a problem setter adds them.
      </p>
    );
  const over = at === "ended" || at === "final";
  const [runs, talk] = await Promise.all([
    submissions(me, { taskId: p.id, contestId: mock ? null : c.id }),
    over ? threads(me, { contest: c.id }) : [],
  ]);
  const mine = mock ? sentIn(mock, problems, runs) : runs;
  const canSubmit =
    at === "running" && who.who !== null && who.disqualified === null;
  return (
    <>
      {at === "upcoming" && (
        <p className="note">
          Students can’t see this yet. The problems open at{" "}
          {fmtStamp(c.start_at)}.
        </p>
      )}
      <ProblemPicker
        c={c}
        problems={problems}
        running={at === "running" || mock !== undefined}
        current={p.id}
      />
      <ViewTransition key={p.id} enter="swap" exit="swap" default="none">
        <div>
          <ProblemBody p={p} title={`${p.letter}. ${p.title}`}>
            {!mock && at !== "upcoming" && (
              <Section title="From your terminal" panel>
                <ol className="stack steps" style={{ gap: 12 }}>
                  <li>
                    <p>Get the problem’s folder.</p>
                    <Command>{`pandai get ${p.id}`}</Command>
                  </li>
                  {canSubmit && (
                    <li>
                      <p>
                        Write your solution in <code>{p.spec.entry}</code>, then
                        send it from inside that folder.
                      </p>
                      <Command>pandai submit</Command>
                    </li>
                  )}
                </ol>
                <Colab id={p.id} gpu={p.spec.gpu} />
              </Section>
            )}
            {canSubmit && (
              <Section title={`Or submit ${p.letter} here`} panel>
                <SubmitForm
                  taskId={p.id}
                  contestId={c.id}
                  entry={p.spec.entry}
                  sizeLimitMb={p.spec.size_limit_mb}
                  left={Math.max(0, p.cap - p.used)}
                />
              </Section>
            )}
            {mock && (
              <Section
                title={`Submit to ${p.letter}`}
                panel
                meta={
                  <span className="num">
                    {Math.max(0, p.cap - p.used)} of {p.cap} left
                  </span>
                }
              >
                <div className="stack" style={{ gap: 12 }}>
                  <Command>{`pandai get ${p.id}`}</Command>
                  <Command>pandai submit</Command>
                  <Colab id={p.id} gpu={p.spec.gpu} />
                  <p className="muted small">
                    Your code runs on your computer, never on the judge. The
                    first {p.cap} submissions count here; more are practice
                    only. Your best two on validation are your finals.
                  </p>
                </div>
              </Section>
            )}
            {at === "running" && who.who === null && (
              <p className="note">
                This is a team contest and you are not on a team in it. You can
                read the problems.
              </p>
            )}
            <Section
              title={
                who.team && !mock
                  ? `${who.team}’s submissions`
                  : "My submissions"
              }
              meta={
                at !== "upcoming" && (
                  <>
                    <Link
                      href={`/contests/${c.id}/submissions?p=${p.id}`}
                      className="link"
                    >
                      All
                    </Link>
                    {" or "}
                    <Link
                      href={`/contests/${c.id}/leaderboard?p=${p.id}`}
                      className="link"
                    >
                      the leaderboard of {p.letter}
                    </Link>
                  </>
                )
              }
            >
              {canSubmit ? (
                <Finals
                  contestId={c.id}
                  taskId={p.id}
                  rows={mine.map((s) => ({
                    id: s.id,
                    status: s.status,
                    verdict: s.verdict,
                    counted: s.counted,
                    selected: s.selected,
                    at: when(s),
                    score: fmtScore(s.splits.validation?.raw),
                    by: who.team ? s.who : null,
                  }))}
                />
              ) : (
                <SubmissionList rows={mine} empty="None for this problem." />
              )}
            </Section>
            {at === "final" && p.state === "open" && (
              <p>
                <Link
                  href={`/problems/${p.id}`}
                  className="button"
                  transitionTypes={["forward"]}
                >
                  Practise it
                </Link>
              </p>
            )}
          </ProblemBody>
        </div>
      </ViewTransition>
      {over && (
        <Section
          title="Discussion"
          meta={
            <Link
              href={`/forum/new?contest=${c.id}`}
              className="link"
              transitionTypes={["forward"]}
            >
              New thread
            </Link>
          }
        >
          {talk.length === 0 ? (
            <p className="muted">
              Nobody has written about this contest yet. What worked for you?
            </p>
          ) : (
            <ThreadList rows={talk} about={false} />
          )}
        </Section>
      )}
    </>
  );
}

/** Before the start: what to know, and who is coming or on my team. */
async function Before({ me, c, who }: { me: User; c: Contest; who: Entry }) {
  const coming = c.kind === "individual" ? await entrants(me, c.id) : [];
  return (
    <div className="split">
      <div className="stack" style={{ gap: 40 }}>
        <Section title="What to expect">
          <div className="stack" style={{ gap: 14 }}>
            {c.description && (
              <p className="lede" style={{ whiteSpace: "pre-wrap" }}>
                {c.description}
              </p>
            )}
            <p className="lede">
              The problems open here when the clock reaches zero. The judge runs
              each file you send and shows its validation score right away.
              Before the end, pick up to two submissions per problem as your
              finals: only those are scored on the hidden test data.
            </p>
          </div>
        </Section>
        {coming.length > 0 && (
          <Section title="Registered" meta={coming.length}>
            <ul className="names">
              {coming.map((p) => (
                <li key={p.id}>
                  {!p.official && <abbr title="Out of competition">*</abbr>}
                  <Who p={p} />
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
      <aside className="stack">
        {c.kind === "team" && (
          <Section title={who.team ?? "Your team"} panel>
            {who.team ? (
              <ul className="stack" style={{ gap: 6 }}>
                {who.members.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            ) : (
              <p className="muted small">
                You are not on a team in this contest yet. Tell a problem setter
                before it starts: teams are fixed then.
              </p>
            )}
          </Section>
        )}
        <Section title="Rules">
          <Facts
            items={[
              ["Starts", fmtTime(c.start_at)],
              ["Ends", fmtTime(c.end_at)],
              ["Leaderboard freeze", c.freeze_at && fmtTime(c.freeze_at)],
              ["Submissions, CPU problem", c.cap_cpu],
              ["Submissions, GPU problem", c.cap_gpu],
              [
                "Rating",
                c.kind === "individual" &&
                  (c.rated ? "Counts" : "Doesn’t count"),
              ],
            ]}
          />
          <p style={{ marginTop: 14 }}>
            {/* A file, not a page: next/link would try to render it. */}
            <a href={`/contests/${c.id}/calendar`} className="link small">
              Add it to your calendar
            </a>
          </p>
        </Section>
        <PackageDocs />
      </aside>
    </div>
  );
}
