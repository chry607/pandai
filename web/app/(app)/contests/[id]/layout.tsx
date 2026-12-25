import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { startReplay } from "@/app/(app)/actions";
import { ActionButton } from "@/components/action-button";
import { Clock, Sky } from "@/components/clock";
import { EntryNote } from "@/components/entry";
import { Live } from "@/components/live";
import { Bones, Head, Page } from "@/components/page";
import { PhaseWord, schedule, shape } from "@/components/phase";
import { Refresh } from "@/components/refresh";
import { Status } from "@/components/status";
import { marks } from "@/components/submissions";
import { Tabs } from "@/components/tabs";
import { fmtLength, fmtStamp, fmtTime } from "@/lib/format";
import {
  canReplay,
  clarifications,
  type Contest,
  contest,
  contestProblems,
  entry,
  isFrozen,
  phase,
  isOn,
  type Replay,
  replay,
  sentIn,
  submissions,
} from "@/lib/play";
import { requireUser } from "@/lib/user";

type Props = LayoutProps<"/contests/[id]">;

export async function generateMetadata({
  params,
}: {
  params: Props["params"];
}): Promise<Metadata> {
  return { title: (await contest((await params).id))?.title ?? "Contest" };
}

/** The title, the clock and the sky stay while the tabs below change. */
export default function ContestLayout({ children, params }: Props) {
  return (
    <Page>
      <Suspense fallback={<Bones head />}>
        <Top params={params} />
      </Suspense>
      {children}
    </Page>
  );
}

async function Top({ params }: { params: Props["params"] }) {
  const me = await requireUser();
  const c = await contest((await params).id);
  if (!c) notFound();
  const now = new Date();
  const at = phase(c, now);
  const [who, questions, problems, again] = await Promise.all([
    entry(me, c),
    clarifications(me, c.id),
    at === "final" ? contestProblems(me, c) : [],
    at === "final" ? replay(me, c) : undefined,
  ]);
  const started = at !== "upcoming";
  // While my virtual mock is on, the clock and the sky are its own.
  const on = isOn(again, now) ? again : undefined;
  const { start_at, end_at } = on
    ? { start_at: on.started_at, end_at: on.ends_at }
    : c;
  const mine = await submissions(me, { contestId: on ? null : c.id });
  const shown = on ? sentIn(on, problems, mine) : mine;
  // Setters count what still needs an answer; students what they can read.
  const count = me.isSetter
    ? questions.filter((q) => !q.answered_at).length
    : questions.filter((q) => q.answered_at).length;
  const told = questions.filter((q) => q.question === null);

  return (
    <div className="contest-head">
      <Live rows={shown} always={at === "running" || on !== undefined} />
      <div className="contest-top">
        <Head title={c.title} back={{ href: "/contests", label: "Contests" }}>
          <span className="row" style={{ gap: "4px 16px" }}>
            {on ? (
              <Status tone="ok" busy>
                Your virtual mock is on
              </Status>
            ) : (
              <PhaseWord c={c} />
            )}
            <span>{shape(c)}.</span>
            <span>{schedule(c)}</span>
            {me.isSetter && (
              <Link href={`/setter/contests/${c.id}`} className="link">
                Manage
              </Link>
            )}
          </span>
        </Head>
        {(at === "upcoming" || at === "running" || on) && (
          <div className="contest-clock">
            <Clock
              key={at}
              to={(started ? end_at : start_at).toISOString()}
              now={now.toISOString()}
              label={
                on
                  ? "left in your virtual mock"
                  : started
                    ? "left"
                    : "until it starts"
              }
            />
          </div>
        )}
      </div>
      {started && (
        <Sky
          start={start_at.toISOString()}
          end={end_at.toISOString()}
          freeze={on ? null : c.freeze_at?.toISOString()}
          now={now.toISOString()}
          marks={marks(shown)}
        />
      )}
      {(at === "upcoming" || at === "running") && told.length > 0 && (
        <p className="note told">
          <strong>
            Announcement,{" "}
            {started ? fmtTime(told[0].asked_at) : fmtStamp(told[0].asked_at)}
          </strong>
          {told[0].task_title && `${told[0].task_title}: `}
          {told[0].answer}
          {told.length > 1 && (
            <>
              {" "}
              <Link href={`/contests/${c.id}/questions`} className="link">
                {told.length - 1} earlier
              </Link>
            </>
          )}
        </p>
      )}
      {(at === "upcoming" || at === "running") &&
        c.kind === "individual" &&
        !who.fixed &&
        !who.disqualified && <EntryNote me={me} c={c} who={who} />}
      {(again || canReplay(c, problems)) && (
        <ReplayNote
          c={c}
          again={again}
          on={on !== undefined}
          unranked={problems
            .filter((p) => p.spec.interactive)
            .map((p) => p.letter)}
        >
          {canReplay(c, problems) && (
            <ActionButton
              action={startReplay.bind(null, c.id)}
              label={again ? "Start over" : "Start a virtual mock"}
              busy="Starting…"
              confirm={
                on && "Start over? What you have sent so far stops counting."
              }
            />
          )}
        </ReplayNote>
      )}
      {who.disqualified && (
        <p className="note" data-tone="bad">
          {who.team ? "Your team was" : "You were"} disqualified from this
          contest: {who.disqualified}
        </p>
      )}
      {at === "running" && isFrozen(c, now) && !me.isSetter && (
        <p className="note">
          The leaderboard is frozen. Results from now on show on it only at the
          end; your own scores stay up to date here.
        </p>
      )}
      {at === "ended" && (
        <p className="note">
          The contest is over. The final ranking comes once the last submissions
          are graded.
          <Refresh every={10_000} />
        </p>
      )}
      {(started || me.isSetter || told.length > 0) && (
        <Tabs
          label={c.title}
          items={[
            { href: `/contests/${c.id}`, label: "Problems" },
            ...(started
              ? [
                  {
                    href: `/contests/${c.id}/submissions`,
                    label: "Submissions",
                  },
                ]
              : []),
            { href: `/contests/${c.id}/leaderboard`, label: "Leaderboard" },
            { href: `/contests/${c.id}/questions`, label: "Questions", count },
          ]}
        />
      )}
    </div>
  );
}

/** A finished contest can be done as a virtual mock: on one's own clock, with its limits. */
function ReplayNote({
  c,
  again,
  on,
  unranked,
  children,
}: {
  c: Contest;
  again?: Replay;
  on: boolean;
  /** Letters of the interactive problems: practice scores them on public data only. */
  unranked: string[];
  children: React.ReactNode;
}) {
  const length = fmtLength(c.end_at.getTime() - c.start_at.getTime());
  return (
    <div className="note note-action">
      <p>
        {on
          ? "Submit before the clock stops: each problem has the contest’s submission limit. Each problem’s leaderboard shows where your score ranks among the final ones, and only you see that."
          : again
            ? `Your virtual mock ended ${fmtStamp(again.ends_at)}. Each problem’s leaderboard shows where it would have ranked.`
            : `Take this contest as a virtual mock: ${length} on your own clock, with its submission limits, ranked on each problem among the final scores. Only you see that.`}
        {unranked.length > 0 &&
          ` ${unranked.join(", ")} can’t be ranked, because it is scored on public data.`}
      </p>
      {children}
      {on && <Refresh />}
    </div>
  );
}
