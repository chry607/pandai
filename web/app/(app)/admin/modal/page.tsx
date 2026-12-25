import type { Metadata } from "next";
import Link from "next/link";
import { BarList, Days, Meter } from "@/components/charts";
import { Figures, Head, Page, Section, Waiting } from "@/components/page";
import { SubmissionsTable } from "@/components/submissions";
import { MODAL_BUDGET_USD, MODAL_GUARD_USD, requireAdmin } from "@/lib/admin";
import { fmtAgo, fmtInt, fmtStamp, fmtUsd } from "@/lib/format";
import { submissions } from "@/lib/play";
import { requireUser } from "@/lib/user";
import {
  judgeByApp,
  judgeByContest,
  judgeByResource,
  judgeMonth,
  judgePerDay,
} from "../data";

export const metadata: Metadata = { title: "Judge" };

/** Small amounts need more than 2 decimals to be anything but $0.00. */
const usd = (n: number) => fmtUsd(n, n > 0 && n < 0.01 ? 4 : 2);
/** Modal's resource names: "gpu_t4" reads "GPU T4". */
const words = (resource: string) =>
  resource
    .replaceAll("_", " ")
    .replace(/\b(cpu|gpu|[a-z]\d+)\b/gi, (w) => w.toUpperCase())
    .replace(/^./, (c) => c.toUpperCase());

export default function JudgePage() {
  return (
    <Page>
      <Head title="Judge">
        Modal runs every mock submission. When the month’s cost reaches{" "}
        {fmtUsd(MODAL_GUARD_USD, 0)}, new ones wait until you raise the budget
        or the month ends. Practice costs next to nothing.
      </Head>
      <Waiting>
        <Judge />
      </Waiting>
    </Page>
  );
}

async function Judge() {
  await requireAdmin();
  const me = await requireUser();
  const [month, perDay, apps, resources, perContest, unsettled] =
    await Promise.all([
      judgeMonth(),
      judgePerDay(30),
      judgeByApp(30),
      judgeByResource(30),
      judgeByContest(12),
      submissions(me, { all: true, unsettled: true }, 50),
    ]);
  const now = new Date();
  const day = now.getUTCDate();
  const days = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const count = (status: string) =>
    unsettled.filter((s) => s.status === status).length;
  return (
    <>
      <Figures
        items={[
          {
            label: "This month",
            value: usd(month.spent),
            sub: month.syncedAt
              ? `Modal’s total, copied ${fmtAgo(month.syncedAt)}, plus what ran since`
              : "Estimated from run times",
            lead: true,
          },
          {
            label: "By the end of the month",
            value: usd((month.spent / day) * days),
            sub: `at this pace, day ${day} of ${days}`,
          },
          {
            label: "Being graded",
            value: fmtInt(count("running")),
            sub: `${fmtInt(count("queued"))} waiting`,
          },
        ]}
      />
      <Meter
        label="Budget"
        used={month.spent}
        limit={MODAL_BUDGET_USD}
        mark={{
          at: MODAL_GUARD_USD,
          label: `mocks pause at ${fmtUsd(MODAL_GUARD_USD, 0)}`,
        }}
        format={(v) => (v === MODAL_BUDGET_USD ? fmtUsd(v, 0) : usd(v))}
      />
      {!month.syncedAt && (
        <p className="note">
          Modal’s bill has not been copied yet. The API does it every hour once
          it has a Modal token; to do it now, run{" "}
          <code>python admin.py sync-usage</code> in <code>api/</code>.
        </p>
      )}
      <Section
        title="Not settled"
        id="unsettled"
        meta="Waiting, running, or failed because of the judge"
      >
        {unsettled.length === 0 ? (
          <p className="empty">Everything is graded.</p>
        ) : (
          <SubmissionsTable rows={unsettled} who problem place />
        )}
      </Section>
      <Section title="Cost per day" meta="Everything on Modal, last 30 days">
        <Days
          label="Modal cost per day, last 30 days"
          whole={false}
          format={(v) => fmtUsd(v, v > 0 && v < 0.1 ? 3 : 2)}
          data={perDay.map((d) => ({ day: d.day, value: d.cost }))}
        />
      </Section>
      <Section
        title="Cost of each contest"
        meta="Estimated from run times, at most"
      >
        {perContest.length === 0 ? (
          <p className="empty">Nothing has been graded yet.</p>
        ) : (
          <table className="table fold num">
            <thead>
              <tr>
                <th scope="col">Contest</th>
                <th scope="col" className="num">
                  Runs
                </th>
                <th scope="col" className="num">
                  Each
                </th>
                <th scope="col" className="num">
                  Cost
                </th>
              </tr>
            </thead>
            <tbody>
              {perContest.map((c) => (
                <tr key={c.id ?? "none"}>
                  <td data-m="main">
                    {c.id ? (
                      <Link
                        href={`/setter/contests/${c.id}`}
                        className="row-link"
                        transitionTypes={["forward"]}
                      >
                        {c.title}
                      </Link>
                    ) : (
                      "Setters trying problems"
                    )}
                    {c.start_at && (
                      <span className="sub">{fmtStamp(c.start_at)}</span>
                    )}
                  </td>
                  <td className="num">{fmtInt(c.runs)}</td>
                  <td className="num">{fmtUsd(c.cost / c.runs, 3)}</td>
                  <td className="num" data-m="value">
                    {usd(c.cost)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>
      <div className="split even">
        <Section title="By resource" meta="Last 30 days">
          <BarList
            rows={resources.map((r) => ({
              label: words(r.resource),
              value: r.cost,
              display: usd(r.cost),
            }))}
            empty="Nothing ran on Modal in the last 30 days."
          />
        </Section>
        <Section title="By app" meta="Last 30 days">
          <BarList
            rows={apps.map((a) => ({
              label: a.app,
              value: a.cost,
              display: usd(a.cost),
              sub: `${a.environment ?? "unknown"} environment, last ran ${fmtAgo(a.last_used)}`,
            }))}
            empty="Nothing ran on Modal in the last 30 days."
          />
        </Section>
      </div>
    </>
  );
}
