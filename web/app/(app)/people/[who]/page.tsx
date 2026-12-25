import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { FriendStar } from "@/components/friend";
import {
  Bones,
  Facts,
  Figures,
  Page,
  Section,
  Waiting,
} from "@/components/page";
import { Activity, RatingChart } from "@/components/profile-charts";
import { Status } from "@/components/status";
import { ThreadList } from "@/components/threads";
import { Avatar } from "@/components/who";
import { fmtShortDate, plural } from "@/lib/format";
import { threads } from "@/lib/forum";
import { profile } from "@/lib/people";
import {
  activity,
  clearedProblems,
  milestones,
  type Rated,
  ratedContests,
  streaks,
} from "@/lib/profile";
import { fmtMove, rankOf, titleOf } from "@/lib/rating";
import { DIFFICULTY } from "@/lib/syllabus";
import { requireUser } from "@/lib/user";
import { resetProfile } from "../actions";

type Props = PageProps<"/people/[who]">;

const find = async (params: Props["params"]) =>
  profile(await requireUser(), decodeURIComponent((await params).who));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.name ?? "Profile" };
}

export default function PersonPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Person {...props} />
      </Waiting>
    </Page>
  );
}

const ROLE = { student: null, coach: "Problem setter", admin: "Admin" };

async function Person({ params }: Props) {
  const me = await requireUser();
  const p = await find(params);
  if (!p) notFound();
  const [contests, days, cleared, posts] = await Promise.all([
    ratedContests(p.id),
    activity(p.id),
    clearedProblems(p.id),
    threads(me, { by: p.id }, 5),
  ]);
  const mine = p.id === me.id;
  const row = streaks(days);
  const reached = milestones(contests, days, cleared);
  return (
    <>
      <header className="head person-head">
        <Avatar p={p} size={96} />
        <div>
          <h1>{p.name}</h1>
          <p className="row" style={{ gap: "2px 16px" }}>
            {p.rating !== null && (
              <span className="rank-word num" data-rank={rankOf(p.rating)}>
                {titleOf(p.rating)}, {p.rating}
              </span>
            )}
            {ROLE[p.role] && <span>{ROLE[p.role]}</span>}
            {p.real_name && <span>{p.real_name}</span>}
            {!p.allowlisted && <Status>No longer here</Status>}
          </p>
          {p.bio && <p className="person-bio">{p.bio}</p>}
          {p.link && (
            <p>
              <a href={p.link} className="link" rel="noreferrer nofollow">
                {p.link.replace(/^https?:\/\/(www\.)?|\/$/g, "")}
              </a>
            </p>
          )}
        </div>
        <div className="head-actions">
          {mine ? (
            <Link
              href="/account"
              className="button"
              transitionTypes={["forward"]}
            >
              Change your profile
            </Link>
          ) : (
            <FriendStar id={p.id} name={p.name} friend={p.friend} label />
          )}
          {me.isSetter &&
            !mine &&
            (p.handle || p.bio || p.link || p.picture) &&
            (p.role === "student" || me.isAdmin) && (
              <ActionButton
                action={resetProfile.bind(null, p.id)}
                label="Clear the profile"
                busy="Clearing…"
                className="button plain"
                confirm={`Remove the name, text, link and picture ${p.name} chose? They can set new ones.`}
              />
            )}
        </div>
      </header>

      <Figures
        items={[
          { label: "Problems cleared", value: cleared.length },
          { label: "Rated contests", value: contests.length },
          {
            label: "Best rating",
            value: contests.length
              ? Math.max(...contests.map((c) => c.after))
              : "–",
          },
          {
            label: "Days in a row",
            value: row.now,
            sub: row.best > row.now && `${row.best} at best`,
          },
        ]}
      />

      <div className="split">
        <div className="stack" style={{ gap: 44 }}>
          <Section
            title="Rating"
            meta={contests.length > 0 && "After each rated contest"}
          >
            {contests.length === 0 ? (
              <p className="muted">
                {mine ? "You have" : `${p.name} has`} no rating yet. It comes
                with the first rated contest that is final.
              </p>
            ) : (
              <>
                <RatingChart rows={contests} />
                <Contests rows={contests} />
              </>
            )}
          </Section>
          <Section title="Activity">
            <Activity days={days} />
          </Section>
          {posts.length > 0 && (
            <Section title="In the forum">
              <ThreadList rows={posts} />
            </Section>
          )}
        </div>
        <aside className="stack">
          <Section title="Cleared" meta="At the reference mark, or above it">
            {cleared.length === 0 ? (
              <p className="muted small">No problem yet.</p>
            ) : (
              <ul className="stack" style={{ gap: 8 }}>
                {[...cleared].reverse().map((t) => (
                  <li key={t.id} className="row between small">
                    {t.open ? (
                      <Link href={`/problems/${t.id}`} className="link">
                        {t.title}
                      </Link>
                    ) : (
                      <span>{t.title}</span>
                    )}
                    <span className="muted num">
                      {t.difficulty && `${DIFFICULTY[t.difficulty]}, `}
                      {fmtShortDate(t.at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Milestones">
            <Facts
              items={[
                ...reached.map(([name, at]): [string, string] => [
                  name,
                  fmtShortDate(at),
                ]),
                ["Joined", fmtShortDate(p.joined)],
              ]}
            />
          </Section>
          {p.friends_of > 0 && (
            <p className="muted small">
              On the friends list of {plural(p.friends_of, "person", "people")}.
            </p>
          )}
        </aside>
      </div>
    </>
  );
}

function Contests({ rows }: { rows: Rated[] }) {
  return (
    <table className="table fold num" style={{ marginTop: 28 }}>
      <thead>
        <tr>
          <th scope="col">Contest</th>
          <th scope="col" className="num">
            Place
          </th>
          <th scope="col" className="num">
            Change
          </th>
          <th scope="col" className="num">
            Rating
          </th>
        </tr>
      </thead>
      <tbody>
        {[...rows].reverse().map((c) => (
          <tr key={c.id}>
            <td className="main-cell" data-m="main">
              <Link
                href={`/contests/${c.id}/leaderboard`}
                className="row-link"
                transitionTypes={["forward"]}
              >
                {c.title}
              </Link>
              <small>{fmtShortDate(c.end_at)}</small>
            </td>
            <td className="num">
              {c.place} of {c.of}
            </td>
            <td className="num" data-m="value">
              <span
                className={
                  c.after > c.before
                    ? "up"
                    : c.after < c.before
                      ? "down"
                      : "muted"
                }
              >
                {fmtMove(c.after - c.before)}
              </span>
              <span className="fold-only"> to {c.after}</span>
            </td>
            <td className="num">{c.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
