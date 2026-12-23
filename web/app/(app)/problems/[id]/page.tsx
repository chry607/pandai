import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Command } from "@/components/motion";
import { Bones, Head, Page, Section, Waiting } from "@/components/page";
import { ProblemBody } from "@/components/problem";
import { SubmissionList } from "@/components/submissions";
import { Track } from "@/components/track";
import { callApi } from "@/lib/api";
import { fmtScore } from "@/lib/format";
import { MAX_PRACTICE, type Practice, problem, submissions } from "@/lib/play";
import { requireUser } from "@/lib/user";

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
  const mine = await submissions(me, { taskId: p.id, contestId: null }, 20);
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
            {/* Until then the kit is private on Hugging Face, for setters too. */}
            {p.state === "open" && (
              <a href={`/problems/${p.id}/kit`} className="button">
                Download the kit
              </a>
            )}
          </>
        }
      >
        {p.state === "open"
          ? "Open for practice."
          : p.state === "contest"
            ? "In a contest that has not ended: students can’t see it here yet."
            : "Not open yet: only problem setters see it."}
      </Head>
      <ProblemBody p={p}>
        <PracticePanel p={p} />
        {!p.spec.interactive && (
          <>
            <Section title="My runs">
              <SubmissionList rows={mine} empty="No runs yet." />
            </Section>
            <Section
              title="Best practice scores"
              meta="On validation, for this version"
            >
              <Suspense fallback={<Bones />}>
                <Standings id={p.id} />
              </Suspense>
            </Section>
          </>
        )}
      </ProblemBody>
    </>
  );
}

/** Practice runs on the student's own computer (PLAN.md §2). */
function PracticePanel({ p }: { p: Practice }) {
  const left = MAX_PRACTICE - p.runs;
  return (
    <Section
      title="Practise on your computer"
      panel
      meta={!p.spec.interactive && <span className="num">{left} left</span>}
    >
      <div className="stack" style={{ gap: 14 }}>
        {p.best !== null && (
          <div>
            <p className="row between num" style={{ marginBottom: 6 }}>
              <span>My best: {fmtScore(p.best)}</span>
              <span className="muted">{p.points?.toFixed(1)} points</span>
            </p>
            <Track points={p.points} />
          </div>
        )}
        <ol className="stack steps" style={{ gap: 12 }}>
          <li>
            <p>Get the problem’s folder.</p>
            <Command>{`icaic get ${p.id}`}</Command>
          </li>
          <li>
            <p>
              Write <code>{p.spec.entry}</code> there and check it on the public
              data.
            </p>
            <Command>icaic test</Command>
          </li>
          {!p.spec.interactive && (
            <li>
              <p>Score it on the hidden data.</p>
              <Command>icaic evaluate</Command>
            </li>
          )}
        </ol>
        <p className="muted small">
          {p.spec.interactive
            ? "In this problem the hidden data would give the answer away, so it is scored on your computer, on the public maps."
            : "Your code runs on your machine. The hidden inputs are deleted before it starts, and only its outputs are sent."}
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

async function Standings({ id }: { id: string }) {
  const r = await callApi<{ rows: Row[] }>(
    `/tasks/${encodeURIComponent(id)}/leaderboard`,
  );
  if (!r.ok) return <p className="error-text">{r.error}</p>;
  const { rows } = r.data;
  if (rows.length === 0)
    return <p className="muted small">Nobody has a score yet.</p>;
  return (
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
        {rows.map((x) => (
          <tr key={x.user_id} data-me={x.me || undefined}>
            <td className="num">{x.rank}</td>
            <td>{x.name}</td>
            <td className="num muted">{fmtScore(x.raw)}</td>
            <td className="num">{x.points.toFixed(1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
