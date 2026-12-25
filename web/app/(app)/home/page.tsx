import { createHash } from "node:crypto";
import type { Metadata } from "next";
import { connection } from "next/server";
import Link from "next/link";
import { Suspense } from "react";
import { Clock } from "@/components/clock";
import { Live } from "@/components/live";
import { Bones, Head, Page, Section, Waiting } from "@/components/page";
import { schedule, shape } from "@/components/phase";
import { due, Progress } from "@/components/plans";
import { crowd, PracticeTable } from "@/components/practice-table";
import { RunningContest } from "@/components/running";
import { SubmissionsTable } from "@/components/submissions";
import { fmtDate, fmtShortDate } from "@/lib/format";
import { threads } from "@/lib/forum";
import { plans } from "@/lib/plans";
import {
  type Contest,
  entry,
  liveContest,
  phase,
  type Practice as Problem,
  problems,
  replaysOn,
  submissions,
} from "@/lib/play";
import { DIFFICULTY } from "@/lib/syllabus";
import { requireUser, type User } from "@/lib/user";

export const metadata: Metadata = { title: "Home" };

export default function HomePage() {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Today />
        <Suspense fallback={<Bones />}>
          <Practice />
        </Suspense>
      </Waiting>
    </Page>
  );
}

async function Today() {
  await connection();
  const me = await requireUser();
  const [c, virtual] = await Promise.all([liveContest(), replaysOn(me)]);
  return (
    <>
      <Head title={fmtDate(new Date())} />
      {virtual.map((v) => (
        <RunningContest key={v.id} me={me} c={v} virtual />
      ))}
      {!c ? (
        <p className="empty">
          <strong>No contest this week.</strong>
          The next one shows here with its countdown.
        </p>
      ) : phase(c) === "running" ? (
        <RunningContest me={me} c={c} />
      ) : (
        <Next me={me} c={c} />
      )}
    </>
  );
}

async function Next({ me, c }: { me: User; c: Contest }) {
  const { team, members } = await entry(me, c);
  return (
    <section className="home-now" aria-label={c.title}>
      <div className="contest-top">
        <div>
          <h2 className="title">{c.title}</h2>
          <p className="muted" style={{ marginTop: 6 }}>
            {shape(c)}. {schedule(c)}
          </p>
          {c.kind === "team" && (
            <p className="muted">
              {team
                ? `You are on ${team}, with ${members.length - 1} others.`
                : "You are not on a team yet."}
            </p>
          )}
        </div>
        <div className="contest-clock">
          <Clock
            to={c.start_at.toISOString()}
            now={new Date().toISOString()}
            label="until it starts"
          />
        </div>
      </div>
      <div className="row">
        <Link
          href={`/contests/${c.id}`}
          className="button"
          transitionTypes={["forward"]}
        >
          See the rules
        </Link>
      </div>
    </section>
  );
}

/** The same problem for everybody, a new one on Mondays. One that opens later rarely changes it. */
function ofTheWeek(open: Problem[]) {
  // Days since a Monday, in Manila.
  const week = Math.floor((Date.now() / 864e5 + 8 / 24 + 3) / 7);
  const lot = (p: Problem) =>
    createHash("md5").update(`${week} ${p.id}`).digest("hex");
  return open.toSorted((a, b) => (lot(a) < lot(b) ? -1 : 1)).at(0);
}

async function Practice() {
  const me = await requireUser();
  const [open, recent, study, news] = await Promise.all([
    problems(me).then((all) => all.filter((p) => p.state === "open")),
    submissions(me, { contestId: null }, 5),
    plans(me),
    threads(me, { kind: "announcement" }, 3),
  ]);
  const pick = ofTheWeek(open);
  const plan = study.find((p) => p.done < p.problems.length);
  // What to do next: untried problems, then the ones furthest from the reference.
  const next = [...open]
    .sort((a, b) => (a.points ?? -1) - (b.points ?? -1))
    .slice(0, 6);
  return (
    <div className="split">
      <div className="stack" style={{ gap: 40 }}>
        <Section
          title="Practise next"
          meta={
            <Link href="/problems" className="link">
              All problems
            </Link>
          }
        >
          {next.length === 0 ? (
            <p className="empty">
              <strong>No problems are open for practice yet.</strong>
              They open after the contest that used them.
            </p>
          ) : (
            <PracticeTable rows={next} />
          )}
        </Section>
        {recent.length > 0 && (
          <Section
            title="Latest practice results"
            meta={
              <Link href="/submissions?in=practice" className="link">
                All results
              </Link>
            }
          >
            <Live rows={recent} />
            <SubmissionsTable rows={recent} problem />
          </Section>
        )}
      </div>
      <aside className="stack">
        {pick && (
          <Section title="Problem of the week" panel>
            <Link
              href={`/problems/${pick.id}`}
              className="link"
              transitionTypes={["forward"]}
            >
              {pick.title}
            </Link>
            <p className="muted small" style={{ marginTop: 6 }}>
              {[pick.difficulty && DIFFICULTY[pick.difficulty], crowd(pick)]
                .filter(Boolean)
                .join(", ")}
              .
            </p>
          </Section>
        )}
        {plan && (
          <Section
            title="Study plan"
            meta={
              <Link href="/plans" className="link">
                All plans
              </Link>
            }
          >
            <div className="stack" style={{ gap: 10 }}>
              <p>
                <Link
                  href={`/plans/${plan.id}`}
                  className="link"
                  transitionTypes={["forward"]}
                >
                  {plan.title}
                </Link>
              </p>
              <Progress p={plan} />
              <p className="row between muted small num">
                <span>
                  {plan.done} of {plan.problems.length} done
                </span>
                <span>{due(plan)}</span>
              </p>
            </div>
          </Section>
        )}
        {news.length > 0 && (
          <Section
            title="News"
            meta={
              <Link href="/forum?kind=announcement" className="link">
                All news
              </Link>
            }
          >
            <ul className="stack" style={{ gap: 8 }}>
              {news.map((t) => (
                <li key={t.id} className="row between small">
                  <Link
                    href={`/forum/${t.id}`}
                    className="link"
                    transitionTypes={["forward"]}
                  >
                    {t.title}
                  </Link>
                  <span className="muted num">
                    {fmtShortDate(t.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </aside>
    </div>
  );
}
