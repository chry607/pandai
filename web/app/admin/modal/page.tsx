import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Suspense } from "react";
import { MODAL_BUDGET_USD, requireAdmin } from "@/lib/admin";
import { BarList, Columns, Plan } from "../charts";
import {
  fmtAgo,
  fmtBytes,
  fmtDay,
  fmtInt,
  fmtStamp,
  fmtUsd,
  modalByApp,
  modalByResource,
  modalMonth,
  modalPerDay,
  publishJobs,
} from "../data";
import { Figures, Loading, Section, TitleRow, Status } from "../ui";

const STATUS: Record<string, "ok" | "warn" | "bad"> = {
  published: "ok",
  rejected: "warn",
  failed: "bad",
};

export default function ModalPage() {
  return (
    <Suspense fallback={<Loading title="Modal spend" />}>
      <ModalSpend />
    </Suspense>
  );
}

/** Small amounts need more than 2 decimals to be anything but $0.00. */
const usd = (n: number) => fmtUsd(n, n > 0 && n < 0.01 ? 4 : 2);

async function ModalSpend() {
  await requireAdmin();
  const [month, perDay, apps, resources, jobs] = await Promise.all([
    modalMonth(),
    modalPerDay(30),
    modalByApp(30),
    modalByResource(30),
    publishJobs(8),
  ]);
  const now = new Date();
  const dayOfMonth = now.getUTCDate();
  const daysInMonth = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const projected = (month.spent / dayOfMonth) * daysInMonth;
  const left = MODAL_BUDGET_USD - month.spent;
  const synced = month.syncedAt
    ? `Synced ${fmtAgo(month.syncedAt)}`
    : "Never synced";

  return (
    <>
      <TitleRow
        title="Modal spend"
        line={`${usd(month.spent)} of the ${fmtUsd(MODAL_BUDGET_USD, 0)} monthly budget used; at this pace the month ends near ${usd(projected)}.`}
      >
        <span className="meta">{synced}</span>
      </TitleRow>
      {!month.syncedAt && (
        <p className="notice">
          No Modal data yet. The API copies it every hour once it runs with a
          Modal token; to copy it now, run{" "}
          <code>python admin.py sync-usage</code> from <code>api/</code>.
        </p>
      )}
      <div className="grid">
        <Figures
          items={[
            {
              label: "Spent this month",
              value: usd(month.spent),
              sub: `Billed ${month.billed === null ? "—" : usd(month.billed)} after credits`,
              lead: true,
            },
            {
              label: "Left in the budget",
              value: usd(Math.max(0, left)),
              sub:
                left < 0 ? (
                  <span className="bad">{usd(-left)} over</span>
                ) : (
                  `of ${fmtUsd(MODAL_BUDGET_USD, 0)}`
                ),
            },
            {
              label: "Month-end pace",
              value: usd(projected),
              sub: `day ${dayOfMonth} of ${daysInMonth}, UTC`,
            },
          ]}
        />

        <Section
          title="Cost per day"
          meta="Last 30 days, all apps"
          className="span-8"
        >
          <Columns
            data={perDay.map((d) => ({
              key: d.day,
              label: fmtDay(d.day),
              value: Number(d.cost),
              tip: `${fmtDay(d.day)}: ${usd(Number(d.cost))}`,
            }))}
            format={(v) => fmtUsd(v, v > 0 && v < 0.1 ? 3 : 2)}
            integer={false}
            labelEvery={7}
            caption="Modal cost per day, last 30 days"
          />
        </Section>

        <Section title="Budget" meta="This month" className="span-4">
          <Plan
            used={month.spent}
            limit={MODAL_BUDGET_USD}
            format={(v) => fmtUsd(v, 0)}
            label="Modal spend against the budget"
          />
          <h3 className="subhead">By resource, last 30 days</h3>
          <BarList
            rows={resources.map((r) => ({
              label: r.resource,
              value: Number(r.cost),
              display: usd(Number(r.cost)),
            }))}
            empty="Nothing ran on Modal in the last 30 days."
          />
        </Section>

        <Section title="Apps" meta="Last 30 days" className="span-7">
          {apps.length === 0 ? (
            <p className="empty">Nothing ran on Modal in the last 30 days.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>App</TableHead>
                  <TableHead className="num">Hours billed</TableHead>
                  <TableHead className="num">Last ran</TableHead>
                  <TableHead className="num">Cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {apps.map((a) => (
                  <TableRow key={a.app}>
                    <TableCell>
                      {a.app}
                      <span className="sub">
                        {a.environment ?? "—"} environment
                      </span>
                    </TableCell>
                    <TableCell className="num">{fmtInt(a.hours)}</TableCell>
                    <TableCell className="num">{fmtAgo(a.last_used)}</TableCell>
                    <TableCell className="num">{usd(Number(a.cost))}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>

        <Section
          title="Task publishing"
          meta="Latest runs of publish_task"
          className="span-5"
        >
          {jobs.length === 0 ? (
            <p className="empty">
              No task has been published from the website or CLI yet.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Task</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="num">Started</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobs.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell>
                      {j.task ?? <span className="dash">—</span>}
                      <span className="sub">
                        {j.name ?? "Unknown"} · {fmtBytes(j.size_bytes)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span title={j.error ?? undefined}>
                        <Status tone={STATUS[j.status]}>
                          {j.status[0].toUpperCase() + j.status.slice(1)}
                        </Status>
                      </span>
                    </TableCell>
                    <TableCell className="num">
                      {fmtStamp(j.created_at)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Section>
      </div>
    </>
  );
}
