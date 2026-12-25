import Link from "next/link";
import { notFound } from "next/navigation";
import { BoardTable } from "@/components/board";
import { Section } from "@/components/page";
import { Refresh } from "@/components/refresh";
import { Tab } from "@/components/tab";
import { callApi } from "@/lib/api";
import { type Board, REPLAY } from "@/lib/board";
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
    return `Final: the two submissions each entry picked, scored on the hidden test data.${
      board.rows.some((r) => r.id === REPLAY)
        ? " Your virtual mock stands where it would have ranked."
        : ""
    }`;
  if (board.mode === "frozen")
    return `Frozen at ${fmtTime(c.freeze_at!)}: results from before then, on validation data.`;
  return seesAll && isFrozen(c)
    ? "Live, on validation data. Students see the board as it was at the freeze."
    : "Live, on validation data. The final ranking uses the hidden test data.";
}

/** What the marks beside a name stand for; only those that are on the board. */
function Legend({ board }: { board: Board }) {
  const replay = board.rows.some((r) => r.id === REPLAY);
  const guests = board.rows.some((r) => !r.official && r.id !== REPLAY);
  if (!replay && !guests) return null;
  return (
    <p className="lede small" style={{ marginTop: 14 }}>
      {guests &&
        "* Out of competition: scored like everyone, with the place they would have had in brackets. They change nobody’s place, points or rating. "}
      {replay && "# Your virtual mock, which only you see."}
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
  const asStudent = me.isSetter && (await searchParams).as === "student";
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
  const extra = await boardPeople(
    me,
    c,
    board.rows.map((x) => x.id),
  );
  return (
    <>
      {at === "running" && <Refresh />}
      <Section
        title="Standings"
        meta={
          me.isSetter &&
          isFrozen(c) && (
            <Link
              href={`/contests/${c.id}/leaderboard${asStudent ? "" : "?as=student"}`}
              className="link"
              scroll={false}
            >
              {asStudent ? "Show everything" : "Show it as students see it"}
            </Link>
          )
        }
      >
        <p className="lede" style={{ marginBottom: 18 }}>
          {explain(c, board, me.isSetter && !asStudent)}
        </p>
        {board.rows.length === 0 ? (
          <p className="empty">
            <strong>Nobody is on the board yet.</strong>
            The first graded submission opens it.
          </p>
        ) : (
          <BoardTable board={board} extra={extra} />
        )}
        <Legend board={board} />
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
      <Section title="How points work">
        <p className="lede">
          Each problem gives up to 100 points. 0 is the baseline solution; 100
          is 90% of the way from the baseline to the reference solution, or the
          best submission if that is better. Under each score: how far into the
          contest it was sent, and out of how many. Equal totals are ranked by
          that time.
          {c.rated &&
            " Once the contest is final, the ranking moves everybody’s rating: beating people rated above you moves it most."}
        </p>
      </Section>
    </>
  );
}
