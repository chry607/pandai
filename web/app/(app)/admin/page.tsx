import type { Metadata } from "next";
import Link from "next/link";
import { Days } from "@/components/charts";
import {
  Facts,
  Figures,
  Head,
  Page,
  Section,
  Waiting,
} from "@/components/page";
import { Status, type Tone } from "@/components/status";
import { MODAL_GUARD_USD, requireAdmin } from "@/lib/admin";
import {
  fmtAgo,
  fmtBytes,
  fmtChange,
  fmtDay,
  fmtInt,
  fmtUsd,
  plural,
} from "@/lib/format";
import {
  accounts,
  attention,
  dbSize,
  judgeMonth,
  REASON,
  recentSignIns,
  signInSummary,
  visitsPerDay,
  visitTotals,
} from "./data";

export const metadata: Metadata = { title: "Overview" };

export default function OverviewPage() {
  return (
    <Page>
      <Head
        title="Overview"
        actions={
          <Link href="/admin/users#add" className="button">
            Add a person
          </Link>
        }
      />
      <Waiting>
        <Overview />
      </Waiting>
    </Page>
  );
}

type Item = { tone: Tone; text: string; href: string; go: string };

async function Overview() {
  await requireAdmin();
  const [open, perDay, totals, signIns, recent, people, judge, size] =
    await Promise.all([
      attention(),
      visitsPerDay(30),
      visitTotals(7),
      signInSummary(7),
      recentSignIns(8),
      accounts(),
      judgeMonth(),
      dbSize(),
    ]);
  const noLogin = people.filter((p) => p.allowlisted && !p.auth_id).length;
  const items = (
    [
      judge.spent >= MODAL_GUARD_USD
        ? {
            tone: "bad",
            text: "Mock grading is paused: this month’s judge budget is used up",
            href: "/admin/modal",
            go: "Judge",
          }
        : judge.spent >= 0.8 * MODAL_GUARD_USD && {
            tone: "warn",
            text: `The judge has used ${fmtUsd(judge.spent)} of ${fmtUsd(MODAL_GUARD_USD, 0)} this month`,
            href: "/admin/modal",
            go: "Judge",
          },
      open.crashed > 0 && {
        tone: "bad",
        text: `The judge failed on ${plural(open.crashed, "submission")} in the last 7 days`,
        href: "/admin/modal#unsettled",
        go: "Grade them again",
      },
      open.waiting > 0 && {
        tone: "warn",
        text: `${plural(open.waiting, "submission waits", "submissions wait")} for the judge`,
        href: "/admin/modal#unsettled",
        go: "Judge",
      },
      open.publish_failed > 0 && {
        tone: "bad",
        text: `Publishing failed ${plural(open.publish_failed, "time")} in the last 7 days`,
        href: "/setter",
        go: "Problem bank",
      },
      open.questions > 0 && {
        tone: "warn",
        text: `${plural(open.questions, "question waits", "questions wait")} for an answer in a contest`,
        href: `/contests/${open.contest}/questions`,
        go: "Answer",
      },
      noLogin > 0 && {
        tone: "warn",
        text: `${plural(noLogin, "account has", "accounts have")} no way to sign in`,
        href: "/admin/users",
        go: "People",
      },
      open.failed_sign_ins > 0 && {
        tone: "quiet",
        text: `${plural(open.failed_sign_ins, "failed sign-in")} in the last 7 days`,
        href: "#sign-ins",
        go: "See the latest",
      },
    ] as (Item | false)[]
  ).filter((i): i is Item => Boolean(i));
  const role = (r: string) => people.filter((p) => p.role === r).length;

  return (
    <>
      <Section title="Needs a look">
        {items.length === 0 ? (
          <p className="empty">Nothing right now.</p>
        ) : (
          <ul className="todo">
            {items.map((i) => (
              <li key={i.text}>
                <Link href={i.href}>
                  <Status tone={i.tone}>{i.text}</Status>
                  <span className="link">{i.go}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Figures
        items={[
          {
            label: "Visits, last 7 days",
            value: fmtInt(totals.visits),
            sub: fmtChange(totals.visits, totals.prev_visits, 7),
          },
          {
            label: "Sign-ins, last 7 days",
            value: fmtInt(signIns.ok),
            sub: `${fmtInt(signIns.failed)} failed`,
          },
          {
            label: "Judge, this month",
            value: fmtUsd(judge.spent),
            sub: `of ${fmtUsd(MODAL_GUARD_USD, 0)} before mocks pause`,
          },
          { label: "Database", value: fmtBytes(size) },
        ]}
      />
      <Section title="Visits per day" meta="A visit is one person on one day">
        <Days
          label="Visits per day, last 30 days"
          format={fmtInt}
          data={perDay.map((d) => ({
            day: d.day,
            value: d.visits,
            tip: `${fmtDay(d.day)}: ${plural(d.visits, "visit")}, ${plural(d.views, "page view")}`,
          }))}
        />
      </Section>
      <div className="split">
        <Section title="Latest sign-ins" id="sign-ins">
          {recent.length === 0 ? (
            <p className="empty">Nobody has tried to sign in yet.</p>
          ) : (
            <table className="table fold num">
              <thead>
                <tr>
                  <th scope="col">Who</th>
                  <th scope="col">Result</th>
                  <th scope="col" className="num">
                    When
                  </th>
                </tr>
              </thead>
              <tbody>
                {recent.map((a, i) => (
                  <tr key={i}>
                    <td data-m="main">
                      {a.name ?? <span className="dash">Not an account</span>}
                      <span className="sub">{a.student_number ?? "–"}</span>
                    </td>
                    <td data-m="main">
                      {a.ok ? (
                        <Status tone="ok">Signed in</Status>
                      ) : (
                        <Status tone="bad">
                          {REASON[a.reason ?? ""] ?? "Failed"}
                        </Status>
                      )}
                    </td>
                    <td className="num" data-m="value">
                      {fmtAgo(a.at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>
        <Section
          title={plural(people.length, "account")}
          meta={
            <Link href="/admin/users" className="link">
              People
            </Link>
          }
        >
          <Facts
            items={[
              ["Students", fmtInt(role("student"))],
              ["Problem setters", fmtInt(role("coach"))],
              ["Admins", fmtInt(role("admin"))],
              [
                "Never signed in",
                fmtInt(people.filter((p) => !p.last_sign_in).length),
              ],
              [
                "Disabled",
                fmtInt(people.filter((p) => !p.allowlisted || p.banned).length),
              ],
            ]}
          />
        </Section>
      </div>
    </>
  );
}
