import { notFound } from "next/navigation";
import { Section } from "@/components/page";
import { ProblemChoice } from "@/components/problem-choice";
import { SubmissionsTable } from "@/components/submissions";
import { Tab } from "@/components/tab";
import { plural } from "@/lib/format";
import {
  contest,
  contestProblems,
  entry,
  isOn,
  phase,
  replay,
  sentIn,
  submissions,
} from "@/lib/play";
import { requireUser } from "@/lib/user";

type Props = PageProps<"/contests/[id]/submissions">;

export default function ContestSubmissionsPage(props: Props) {
  return (
    <Tab>
      <Sent {...props} />
    </Tab>
  );
}

/** One problem at a time. Students see what they or their team sent, problem setters everything. */
async function Sent({ params, searchParams }: Props) {
  const me = await requireUser();
  const c = await contest((await params).id);
  if (!c) notFound();
  const at = phase(c);
  if (at === "upcoming")
    return (
      <p className="empty">
        <strong>No submissions yet.</strong>
        They show here once the contest starts.
      </p>
    );
  const [who, last] = await Promise.all([
    entry(me, c),
    at === "final" ? replay(me, c) : undefined,
  ]);
  const mock = isOn(last) ? last : undefined;
  const problems = await contestProblems(me, c, mock);
  const wanted = (await searchParams).p;
  const p = problems.find((x) => x.id === wanted) ?? problems[0];
  if (!p) return <p className="empty">This contest has no problems.</p>;
  const all = me.isSetter && !mock;
  const runs = await submissions(
    me,
    { taskId: p.id, contestId: mock ? null : c.id, all },
    1000,
  );
  const rows = mock ? sentIn(mock, problems, runs) : runs;
  const left =
    mock || (at === "running" && who.who !== null && !who.disqualified);
  return (
    <>
      <ProblemChoice
        problems={problems}
        current={p.id}
        href={(id) => `/contests/${c.id}/submissions?p=${id}`}
      />
      <Section
        title={`${p.letter}. ${p.title}`}
        meta={
          <span className="num">
            {left
              ? `${Math.max(0, p.cap - p.used)} of ${p.cap} left`
              : plural(rows.length, "submission")}
          </span>
        }
      >
        {rows.length === 0 ? (
          <p className="empty">
            <strong>Nothing sent to {p.letter} yet.</strong>
            Each submission shows here with its result.
          </p>
        ) : (
          <SubmissionsTable rows={rows} who={all || who.team !== null} />
        )}
      </Section>
    </>
  );
}
