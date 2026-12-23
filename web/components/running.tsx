import Link from "next/link";
import { fmtScore } from "@/lib/format";
import {
  type Contest,
  type ContestProblem,
  contestProblems,
  submissions,
} from "@/lib/play";
import type { User } from "@/lib/user";
import { Clock, Sky } from "./clock";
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

/** The contest that is on, as the first thing on a page. */
export async function RunningContest({ me, c }: { me: User; c: Contest }) {
  const now = new Date().toISOString();
  const [problems, mine] = await Promise.all([
    contestProblems(me, c),
    submissions(me, { contestId: c.id }),
  ]);
  return (
    <section className="home-now" aria-label={c.title}>
      <div className="contest-top">
        <div>
          <h2 className="title">{c.title}</h2>
          <p className="muted" style={{ marginTop: 6 }}>
            {shape(c)}
          </p>
        </div>
        <div className="contest-clock">
          <Clock to={c.end_at.toISOString()} now={now} label="left" />
        </div>
      </div>
      <Sky
        start={c.start_at.toISOString()}
        end={c.end_at.toISOString()}
        freeze={c.freeze_at?.toISOString()}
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
          Go to the contest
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
