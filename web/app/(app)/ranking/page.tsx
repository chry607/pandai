import type { Metadata } from "next";
import { FriendStar } from "@/components/friend";
import { Head, Page, Section, Waiting } from "@/components/page";
import { Tabs } from "@/components/tabs";
import { Avatar, Who } from "@/components/who";
import { type Ranked, ranking } from "@/lib/people";
import { rankOf, START, TITLES, titleOf } from "@/lib/rating";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Ranking" };

export default function RankingPage(props: PageProps<"/ranking">) {
  return (
    <Page>
      <Head title="Ranking">
        Ratings move with every rated contest, once it is final.
      </Head>
      <Waiting>
        <Ranking {...props} />
      </Waiting>
    </Page>
  );
}

async function Ranking({ searchParams }: PageProps<"/ranking">) {
  const me = await requireUser();
  const friends = (await searchParams).show === "friends";
  const all = await ranking(me, friends);
  const rated = all.filter((p) => p.rating !== null);
  return (
    <div className="split">
      <div className="stack" style={{ gap: 22 }}>
        <Tabs
          label="Who is shown"
          current={friends ? "/ranking?show=friends" : "/ranking"}
          items={[
            { href: "/ranking", label: "Everyone" },
            { href: "/ranking?show=friends", label: "Friends" },
          ]}
        />
        {friends && all.length <= 1 ? (
          <p className="empty">
            <strong>Nobody is on your list yet.</strong>
            Add people with the star beside their name. They don’t get to know,
            and you can filter every leaderboard by them.
          </p>
        ) : (
          <table className="table num ranking">
            <thead>
              <tr>
                <th scope="col" className="num">
                  #
                </th>
                <th scope="col">Who</th>
                <th scope="col" className="num">
                  Rating
                </th>
                <th scope="col" className="num">
                  Rated contests
                </th>
                <th scope="col" className="num">
                  Cleared
                </th>
                <th scope="col">
                  <span className="sr-only">Friend</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {all.map((p) => (
                <Row
                  key={p.id}
                  p={p}
                  place={
                    p.rating === null
                      ? null
                      : rated.findIndex((x) => x.rating === p.rating) + 1
                  }
                  me={p.id === me.id}
                />
              ))}
            </tbody>
          </table>
        )}
      </div>
      <aside className="stack">
        <Section title="Titles">
          <ul className="titles num">
            {[...TITLES].reverse().map((t) => (
              <li key={t.name}>
                <span className="rank-word" data-rank={rankOf(t.from)}>
                  {t.name}
                </span>
                <span className="muted">
                  {t.from === 0 ? `below ${TITLES[1].from}` : `${t.from}`}
                </span>
              </li>
            ))}
          </ul>
        </Section>
        <Section title="How a rating moves">
          <p className="muted small">
            Everybody starts at {START}. Before a contest, the ratings say which
            place each person can expect. Finish higher and yours rises, finish
            lower and it falls, by more the bigger the surprise. What one person
            gains, others lose. Contests in teams, virtual mocks and results out
            of competition don’t count.
          </p>
        </Section>
      </aside>
    </div>
  );
}

function Row({
  p,
  place,
  me,
}: {
  p: Ranked;
  place: number | null;
  me: boolean;
}) {
  return (
    <tr data-me={me || undefined}>
      <td className="num">{place ?? <span className="dash">–</span>}</td>
      <td>
        <span className="person">
          <Avatar p={p} />
          <span>
            <Who p={p} />
            <span className="sub">
              {p.role !== "student"
                ? "Problem setter"
                : p.rating === null
                  ? "Not rated yet"
                  : titleOf(p.rating)}
            </span>
          </span>
        </span>
      </td>
      <td className="num">{p.rating ?? <span className="dash">–</span>}</td>
      <td className="num">{p.contests}</td>
      <td className="num">{p.cleared}</td>
      <td className="num">
        {!me && <FriendStar id={p.id} name={p.name} friend={p.friend} />}
      </td>
    </tr>
  );
}
