import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Live } from "@/components/live";
import { Colab } from "@/components/colab";
import { Command } from "@/components/motion";
import { Bones, Head, Page, Section, Waiting } from "@/components/page";
import { ProblemBody } from "@/components/problem";
import { Prose } from "@/components/prose";
import { SubmissionList } from "@/components/submissions";
import { crowd } from "@/components/practice-table";
import { ThreadList } from "@/components/threads";
import { Track } from "@/components/track";
import { Who } from "@/components/who";
import { callApi } from "@/lib/api";
import { fmtScore, plural } from "@/lib/format";
import { KINDS, threads } from "@/lib/forum";
import { peopleById } from "@/lib/people";
import { type Practice, problem, submissions } from "@/lib/play";
import { DIFFICULTY, TOPICS, topicHref } from "@/lib/syllabus";
import { requireUser, type User } from "@/lib/user";
import { NoteForm, SaveButton } from "./mine";

type Props = PageProps<"/problems/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await problem(await requireUser(), (await params).id);
  return { title: p?.title ?? "Problem" };
}

export default function ProblemPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <ProblemView {...props} />
      </Waiting>
    </Page>
  );
}

async function ProblemView({ params }: Props) {
  const me = await requireUser();
  const { id } = await params;
  const p = await problem(me, id);
  if (!p) notFound();
  const [mine, posts] = await Promise.all([
    submissions(me, { taskId: p.id, contestId: null }, 20),
    threads(me, { task: p.id }),
  ]);
  const solved = posts.filter(
    (t) => t.kind === "editorial" || t.kind === "solution",
  );
  const talk = posts.filter((t) => !solved.includes(t));
  return (
    <>
      <Head
        title={p.title}
        back={{ href: "/problems", label: "Problems" }}
        actions={
          <>
            {me.isSetter && (
              <Link href={`/setter/problems/${p.id}`} className="button">
                Manage
              </Link>
            )}
            <SaveButton id={p.id} saved={p.saved} />
          </>
        }
      >
        {p.state === "open"
          ? [
              p.difficulty && DIFFICULTY[p.difficulty],
              crowd(p),
              p.cleared && "you too",
            ]
              .filter(Boolean)
              .join(", ") + "."
          : p.state === "contest"
            ? "In a contest that has not ended: students can’t see it here yet."
            : "Not open yet: only problem setters see it."}
      </Head>
      <ProblemBody
        p={p}
        below={
          <>
            {solved.length > 0 && (
              <Section title="Editorial and solutions">
                <div className="stack" style={{ gap: 0 }}>
                  {solved.map((t) => (
                    <details key={t.id} className="cover">
                      <summary>
                        {KINDS[t.kind]}: {t.title}
                      </summary>
                      <Prose text={t.body} people />
                      <p className="small muted">
                        By <Who p={t.author} />.{" "}
                        <Link href={`/forum/${t.id}`} className="link">
                          {t.replies > 0
                            ? plural(t.replies, "reply", "replies")
                            : "Discuss it"}
                        </Link>
                      </p>
                    </details>
                  ))}
                </div>
              </Section>
            )}
            <Section
              title="Discussion"
              meta={
                <>
                  <Link
                    href={`/forum/new?problem=${p.id}`}
                    className="link"
                    transitionTypes={["forward"]}
                  >
                    New thread
                  </Link>
                  {p.cleared && (
                    <>
                      {" or "}
                      <Link
                        href={`/forum/new?problem=${p.id}&kind=solution`}
                        className="link"
                        transitionTypes={["forward"]}
                      >
                        share your solution
                      </Link>
                    </>
                  )}
                </>
              }
            >
              {talk.length === 0 ? (
                <p className="muted">Nobody has asked anything about it yet.</p>
              ) : (
                <ThreadList rows={talk} about={false} />
              )}
            </Section>
          </>
        }
      >
        <PracticePanel p={p} />
        <Section
          title="My runs"
          meta={p.spec.interactive && "On the public data"}
        >
          <Live rows={mine} />
          <SubmissionList rows={mine} empty="No runs yet." />
        </Section>
        {!p.spec.interactive && (
          <Section title="Best practice scores" meta="For this version">
            <Suspense fallback={<Bones />}>
              <Standings me={me} id={p.id} />
            </Suspense>
          </Section>
        )}
        <Section title="My notes">
          <NoteForm id={p.id} note={p.note} />
        </Section>
        {p.topics.length > 0 && (
          <details className="cover">
            <summary>Show its topics, which give a hint</summary>
            <ul>
              {p.topics.map((t) => (
                <li key={t}>
                  <Link href={topicHref(t)} className="link">
                    {TOPICS.get(t)?.title}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )}
      </ProblemBody>
    </>
  );
}

/** Practice runs on the student's own computer (PLAN.md §2). */
function PracticePanel({ p }: { p: Practice }) {
  return (
    <Section title="Practise on your computer" panel meta="No submission limit">
      <div className="stack" style={{ gap: 14 }}>
        {p.best !== null && (
          <div>
            <p className="row between num" style={{ marginBottom: 6 }}>
              <span>My best: {fmtScore(p.best)}</span>
              {p.points !== null && (
                <span className="muted">{p.points.toFixed(1)} points</span>
              )}
            </p>
            {p.points !== null && <Track points={p.points} />}
          </div>
        )}
        <ol className="stack steps" style={{ gap: 12 }}>
          <li>
            <p>Get the problem’s folder.</p>
            <Command>{`pandai get ${p.id}`}</Command>
          </li>
          <li>
            <p>
              Write <code>{p.spec.entry}</code> there and check it on the public
              data.
            </p>
            <Command>pandai test</Command>
          </li>
          <li>
            <p>Put it on this page with its score.</p>
            <Command>pandai submit</Command>
          </li>
        </ol>
        <Colab id={p.id} gpu={p.spec.gpu} />
        <p className="muted small">
          {p.spec.interactive
            ? "In this problem the hidden data would give the answer away, so your computer scores it on the public data. Your file and that score are sent."
            : "Your code runs on your machine. The hidden inputs are deleted before it starts. Your file and its outputs are sent, and the judge scores them."}
        </p>
      </div>
    </Section>
  );
}

type Row = {
  user_id: number;
  name: string | null;
  rank: number;
  points: number;
  raw: number;
  me: boolean;
};

async function Standings({ me, id }: { me: User; id: string }) {
  const r = await callApi<{ split: "validation" | "test"; rows: Row[] }>(
    `/tasks/${encodeURIComponent(id)}/leaderboard`,
  );
  if (!r.ok) return <p className="error-text">{r.error}</p>;
  const { rows, split } = r.data;
  if (rows.length === 0)
    return <p className="muted small">Nobody has a score yet.</p>;
  const people = await peopleById(
    me,
    rows.map((x) => x.user_id),
  );
  return (
    <>
      <p className="muted small" style={{ marginBottom: 10 }}>
        {split === "test"
          ? "Scored on the hidden test data."
          : "Scored on validation data."}
      </p>
      <table className="table num">
        <thead>
          <tr>
            <th scope="col" className="num">
              #
            </th>
            <th scope="col">Who</th>
            <th scope="col" className="num">
              Score
            </th>
            <th scope="col" className="num">
              Points
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((x) => {
            const who = people.get(x.user_id);
            return (
              <tr key={x.user_id} data-me={x.me || undefined}>
                <td className="num">{x.rank}</td>
                <td>{who ? <Who p={who} /> : x.name}</td>
                <td className="num muted">{fmtScore(x.raw)}</td>
                <td className="num">{x.points.toFixed(1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
