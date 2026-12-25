import Link from "next/link";
import { notFound } from "next/navigation";
import { BoardTable } from "@/components/board";
import { Section } from "@/components/page";
import { ProblemChoice } from "@/components/problem-choice";
import { Refresh } from "@/components/refresh";
import { Tab } from "@/components/tab";
import { callApi } from "@/lib/api";
import { type Board, REPLAY, scored } from "@/lib/board";
import { fmtTime } from "@/lib/format";
import { boardPeople } from "@/lib/people";
import { type Contest, contest, isFrozen, phase } from "@/lib/play";
import { requireUser } from "@/lib/user";

type Props = PageProps<"/contests/[id]/leaderboard">;

export default function LeaderboardPage(props: Props) {
  return (
    <Tab>
      <Leaderboard {...props} />
    </Tab>
  );
}

function explain(c: Contest, board: Board, seesAll: boolean) {
  if (board.mode === "final")
    return "Final: everyone’s best final submission, scored on the hidden test data.";
  if (board.mode === "frozen")
    return `Frozen at ${fmtTime(c.freeze_at!)}: results from before then, on validation data.`;
  return seesAll && isFrozen(c)
    ? "Live, on validation data. Students see the board as it was at the freeze."
    : "Live, on validation data. The final ranking uses the hidden test data.";
}

/** What the marks beside a name stand for; only those that are on the board. */
function Legend({ rows }: { rows: Board["rows"] }) {
  const replay = rows.some((r) => r.id === REPLAY);
  const guests = rows.some((r) => !r.official && r.id !== REPLAY);
  if (!replay && !guests) return null;
  return (
    <p className="lede small" style={{ marginTop: 14 }}>
      {guests &&
        "* Out of competition: scored like everyone, with the place they would have had in brackets. They change nobody’s place. "}
      {replay &&
        "# Your virtual mock, where it would have ranked. Only you see it."}
    </p>
  );
}

async function Leaderboard({ params, searchParams }: Props) {
  const me = await requireUser();
  const c = await contest((await params).id);
  if (!c) notFound();
  const at = phase(c);
  if (at === "upcoming")
    return (
      <p className="empty">
        <strong>No results yet.</strong>
        The leaderboard starts with the contest.
      </p>
    );
  const sp = await searchParams;
  const asStudent = me.isSetter && sp.as === "student";
  const r = await callApi<Board>(
    `/contests/${c.id}/leaderboard${asStudent ? "?as_student=true" : ""}`,
  );
  if (!r.ok)
    return (
      <p className="empty">
        <strong>The leaderboard could not be loaded.</strong>
        {r.error}{" "}
        <a href={`/contests/${c.id}/leaderboard`} className="link">
          Try again
        </a>
      </p>
    );
  const board = r.data;
  const problems = board.tasks.map((t, i) => ({
    id: t.task_id,
    letter: String.fromCharCode(65 + i),
    title: t.title,
  }));
  const p = problems.find((x) => x.id === sp.p) ?? problems[0];
  if (!p) return <p className="empty">This contest has no problems.</p>;
  const href = (id: string, student = asStudent) =>
    `/contests/${c.id}/leaderboard?p=${id}${student ? "&as=student" : ""}`;
  const rows = scored(board, p.id);
  const extra = await boardPeople(
    me,
    c,
    rows.map((x) => x.id),
  );
  return (
    <>
      {at === "running" && <Refresh />}
      <ProblemChoice
        problems={problems}
        current={p.id}
        href={(id) => href(id)}
      />
      <Section
        title={`${p.letter}. ${p.title}`}
        meta={
          me.isSetter &&
          isFrozen(c) && (
            <Link href={href(p.id, !asStudent)} className="link" scroll={false}>
              {asStudent ? "Show everything" : "Show it as students see it"}
            </Link>
          )
        }
      >
        <p className="lede" style={{ marginBottom: 18 }}>
          {explain(c, board, me.isSetter && !asStudent)}
        </p>
        {rows.length === 0 ? (
          <p className="empty">
            <strong>Nobody has a score on {p.letter} yet.</strong>
            The first graded submission opens its leaderboard.
          </p>
        ) : (
          <BoardTable key={p.id} board={board} task={p.id} extra={extra} />
        )}
        <Legend rows={rows} />
      </Section>
      {board.disqualified.length > 0 && (
        <Section title="Disqualified">
          <ul className="stack" style={{ gap: 6 }}>
            {board.disqualified.map((d) => (
              <li key={d.id}>
                {d.name}
                {d.reason && <span className="muted">: {d.reason}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
