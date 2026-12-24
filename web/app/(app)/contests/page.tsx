import type { Metadata } from "next";
import Link from "next/link";
import { Head, Page, Section, Waiting } from "@/components/page";
import { shape } from "@/components/phase";
import { RunningContest } from "@/components/running";
import { fmtDate, fmtStamp, fmtTime } from "@/lib/format";
import { type Contest, contests, phase, replaysOn } from "@/lib/play";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Contests" };

export default function ContestsPage() {
  return (
    <Page>
      <Head title="Contests">
        Mock contests under ICAIC’s rules: the judge runs your file, and the two
        submissions you pick are scored on hidden test data at the end.
      </Head>
      <Waiting>
        <List />
      </Waiting>
    </Page>
  );
}

async function List() {
  const me = await requireUser();
  const [all, virtual] = await Promise.all([contests(), replaysOn(me)]);
  const now = new Date();
  const by = (p: string[]) => all.filter((c) => p.includes(phase(c, now)));
  const running = by(["running"]);
  const upcoming = by(["upcoming"]).reverse();
  const past = by(["ended", "final"]);
  return (
    <>
      {running.map((c) => (
        <RunningContest key={c.id} me={me} c={c} />
      ))}
      {virtual.map((c) => (
        <RunningContest key={c.id} me={me} c={c} virtual />
      ))}
      {running.length + upcoming.length === 0 && (
        <p className="empty">
          <strong>No contest is planned right now.</strong>
          The next one shows here with its start time.
        </p>
      )}
      {upcoming.length > 0 && (
        <Section title="Coming up">
          <table className="table fold num">
            <thead>
              <tr>
                <th scope="col">Contest</th>
                <th scope="col">Shape</th>
                <th scope="col" className="num">
                  Starts
                </th>
              </tr>
            </thead>
            <tbody>
              {upcoming.map((c) => (
                <Row
                  key={c.id}
                  c={c}
                  end={
                    c.participants > 0
                      ? `${c.participants} ${c.kind === "team" ? "teams" : "registered"}`
                      : null
                  }
                >
                  {fmtDate(c.start_at)}, {fmtTime(c.start_at)}
                </Row>
              ))}
            </tbody>
          </table>
        </Section>
      )}
      {past.length > 0 && (
        <Section title="Past">
          <p className="lede" style={{ marginBottom: 18 }}>
            Missed one, or want another go? Open it and start a virtual mock:
            the same length and submission limits, on your own clock.
          </p>
          <table className="table fold num">
            <thead>
              <tr>
                <th scope="col">Contest</th>
                <th scope="col">Shape</th>
                <th scope="col" className="num">
                  Ended
                </th>
              </tr>
            </thead>
            <tbody>
              {past.map((c) => (
                <Row
                  key={c.id}
                  c={c}
                  board
                  end={
                    c.finalized_at
                      ? `${c.participants} ${c.kind === "team" ? "teams" : "took part"}`
                      : "scoring the finals"
                  }
                >
                  {fmtStamp(c.end_at)}
                </Row>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </>
  );
}

function Row({
  c,
  board = false,
  end,
  children,
}: {
  c: Contest;
  board?: boolean;
  end: string | null;
  children: React.ReactNode;
}) {
  return (
    <tr>
      <td className="main-cell" data-m="main">
        <Link
          href={`/contests/${c.id}${board ? "/leaderboard" : ""}`}
          className="row-link"
          transitionTypes={["forward"]}
        >
          {c.title}
        </Link>
      </td>
      <td className="muted">{shape(c)}</td>
      <td className="num" data-m="value">
        {children}
        {end && <span className="sub">{end}</span>}
      </td>
    </tr>
  );
}
