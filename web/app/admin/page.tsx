import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { Suspense } from "react";
import { MODAL_BUDGET_USD, ROLE_LABEL, requireAdmin } from "@/lib/admin";
import { BarList, Columns, Plan } from "./charts";
import {
  accounts,
  dbSize,
  fmtAgo,
  fmtBytes,
  fmtChange,
  fmtDay,
  fmtInt,
  fmtUsd,
  plural,
  modalMonth,
  REASON,
  recentSignIns,
  signInSummary,
  topBy,
  visitTotals,
  visitsPerDay,
} from "./data";
import { Figures, Loading, Section, Status, TitleRow } from "./ui";

export default function OverviewPage() {
  return (
    <Suspense fallback={<Loading title="Overview" />}>
      <Overview />
    </Suspense>
  );
}

async function Overview() {
  await requireAdmin();
  const [perDay, totals, signIns, recent, people, modal, size, pages] =
    await Promise.all([
      visitsPerDay(30),
      visitTotals(7),
      signInSummary(7),
      recentSignIns(6),
      accounts(),
      modalMonth(),
      dbSize(),
      topBy("path", 7, 6),
    ]);

  const count = (role: string) => people.filter((p) => p.role === role).length;
  const disabled = people.filter((p) => !p.allowlisted || p.banned).length;
  const neverIn = people.filter((p) => !p.last_sign_in).length;
  const finding =
    signIns.failed > 0
      ? `${plural(signIns.failed, "failed sign-in")} in the last 7 days`
      : `${plural(totals.visits, "visit")} in the last 7 days, no failed sign-ins`;

  return (
    <>
      <TitleRow title="Overview" line={finding}>
        <Link
          href="/admin/users#add"
          className={buttonVariants({ size: "lg" })}
        >
          Add user
        </Link>
      </TitleRow>
      <div className="grid">
        <Figures
          items={[
            {
              label: "Visits, last 7 days",
              value: fmtInt(totals.visits),
              sub: fmtChange(totals.visits, totals.prev_visits)?.concat(
                " vs the 7 days before",
              ),
              lead: true,
            },
            {
              label: "Page views, last 7 days",
              value: fmtInt(totals.views),
              sub: fmtChange(totals.views, totals.prev_views)?.concat(
                " vs the 7 days before",
              ),
            },
            {
              label: "Sign-ins, last 7 days",
              value: fmtInt(signIns.ok),
              sub:
                signIns.failed > 0 ? (
                  <span className="bad">{fmtInt(signIns.failed)} failed</span>
                ) : (
                  "0 failed"
                ),
            },
            {
              label: "Modal spend this month",
              value: fmtUsd(modal.spent),
              sub: `of the ${fmtUsd(MODAL_BUDGET_USD, 0)} budget`,
            },
            {
              label: "Database size",
              value: fmtBytes(size),
              sub: (
                <Link href="/admin/database" className="meta">
                  Tables and usage
                </Link>
              ),
            },
          ]}
        />

        <Section title="Visits per day" meta="Last 30 days" className="span-8">
          <Columns
            data={perDay.map((d) => ({
              key: d.day,
              label: fmtDay(d.day),
              value: d.visits,
              tip: `${fmtDay(d.day)}: ${plural(d.visits, "visit")}, ${plural(d.views, "page view")}`,
            }))}
            format={fmtInt}
            labelEvery={7}
            height={208}
            caption="Visits per day, last 30 days"
          />
        </Section>

        <Section
          title="Top pages"
          meta={<Link href="/admin/traffic">Last 7 days · All traffic</Link>}
          className="span-4"
        >
          <BarList
            rows={pages.map((p) => ({
              label: p.key,
              value: p.views,
              display: plural(p.views, "view"),
            }))}
            empty="No page views in the last 7 days."
          />
        </Section>

        <Section title="Sign-in attempts" meta="Latest 6" className="span-7">
          {recent.length === 0 ? (
            <p className="empty">No one has tried to sign in yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Who</TableHead>
                  <TableHead>Result</TableHead>
                  <TableHead className="num">When</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recent.map((a, i) => (
                  <TableRow key={i}>
                    <TableCell>
                      {a.name ?? <span className="dash">Not an account</span>}
                      <span className="sub num">{a.student_number ?? "—"}</span>
                    </TableCell>
                    <TableCell>
                      {a.ok ? (
                        <Status tone="ok">Signed in</Status>
                      ) : (
                        <Status tone="bad">
                          {REASON[a.reason ?? ""] ?? "Failed"}
                        </Status>
                      )}
                    </TableCell>
                    <TableCell className="num">{fmtAgo(a.at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>

        <Section
          title="Accounts"
          meta={`${fmtInt(people.length)} in total`}
          className="span-5"
        >
          <dl className="kv">
            {(["student", "coach", "admin"] as const).map((r) => (
              <div key={r} style={{ display: "contents" }}>
                <dt>{ROLE_LABEL[r]}s</dt>
                <dd>{fmtInt(count(r))}</dd>
              </div>
            ))}
            <dt>Never signed in</dt>
            <dd>{fmtInt(neverIn)}</dd>
            <dt>Disabled</dt>
            <dd>{fmtInt(disabled)}</dd>
          </dl>
          <h3 className="subhead">
            Modal budget{" "}
            <span className="meta num">{fmtUsd(modal.spent)} spent</span>
          </h3>
          <div>
            <Plan
              used={modal.spent}
              limit={MODAL_BUDGET_USD}
              format={(v) => fmtUsd(v, 0)}
              label="Modal spend this month"
            />
          </div>
          <p className="meta" style={{ marginTop: 16 }}>
            <Link href="/admin/users" className="meta">
              Manage users
            </Link>
          </p>
        </Section>
      </div>
    </>
  );
}
