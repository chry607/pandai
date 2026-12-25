import Link from "next/link";
import { fmtScore } from "@/lib/format";
import {
  type Contest,
  type ContestProblem,
  contestProblems,
  replay,
  sentIn,
  submissions,
} from "@/lib/play";
import type { User } from "@/lib/user";
import { Clock, Sky } from "./clock";
import { Live } from "./live";
import { shape } from "./phase";
import { marks } from "./submissions";
import { Track } from "./track";

/** The contest's problems with where I stand on each: my best, its points, submissions left. */
export function ProblemPicker({
  c,
  problems,
  running,
  current,
}: {
  c: Contest;
  problems: ContestProblem[];
  running: boolean;
  /** The one that is open below. */
  current?: string;
}) {
  return (
    <nav className="problem-picker" aria-label={`Problems of ${c.title}`}>
      {problems.map((x) => (
        <Link
          key={x.id}
          href={`/contests/${c.id}?p=${x.id}`}
          scroll={!current}
          aria-current={x.id === current ? "true" : undefined}
          transitionTypes={current ? undefined : ["forward"]}
        >
          <strong>
            <span>{x.letter}</span>
            {x.title}
          </strong>
          <Track points={x.points} />
          <span className="row num">
            <span>{x.best === null ? "No score yet" : fmtScore(x.best)}</span>
            <span>
              {running
                ? `${Math.max(0, x.cap - x.used)} of ${x.cap} left`
                : `${x.used} sent`}
            </span>
          </span>
        </Link>
      ))}
    </nav>
  );
}

/** The contest that is on, or my virtual mock of one, as the first thing on a page. */
export async function RunningContest({
  me,
  c,
  virtual = false,
}: {
  me: User;
  c: Contest;
  virtual?: boolean;
}) {
  const now = new Date().toISOString();
  const mock = virtual ? await replay(me, c) : undefined;
  const [problems, runs] = await Promise.all([
    contestProblems(me, c, mock),
    submissions(me, { contestId: mock ? null : c.id }),
  ]);
  const mine = mock ? sentIn(mock, problems, runs) : runs;
  const { start_at, end_at } = mock
    ? { start_at: mock.started_at, end_at: mock.ends_at }
    : c;
  return (
    <section className="home-now" aria-label={c.title}>
      <Live rows={mine} always />
      <div className="contest-top">
        <div>
          <h2 className="title">{c.title}</h2>
          <p className="muted" style={{ marginTop: 6 }}>
            {virtual && "Your virtual mock. "}
            {shape(c)}
          </p>
        </div>
        <div className="contest-clock">
          <Clock to={end_at.toISOString()} now={now} label="left" />
        </div>
      </div>
      <Sky
        start={start_at.toISOString()}
        end={end_at.toISOString()}
        freeze={mock ? null : c.freeze_at?.toISOString()}
        now={now}
        marks={marks(mine)}
      />
      <ProblemPicker c={c} problems={problems} running />
      <div className="row">
        <Link
          href={`/contests/${c.id}`}
          className="button primary"
          transitionTypes={["forward"]}
        >
          {virtual ? "Go to the virtual mock" : "Go to the contest"}
        </Link>
        <Link
          href={`/contests/${c.id}/leaderboard`}
          className="button"
          transitionTypes={["forward"]}
        >
          Leaderboard
        </Link>
      </div>
    </section>
  );
}
