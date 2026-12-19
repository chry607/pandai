import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Suspense } from "react";
import { currentBranch, requireAdmin } from "@/lib/admin";
import { BarList, Line, Plan } from "../charts";
import {
  dbActivity,
  dbSize,
  fmtBytes,
  fmtDay,
  fmtInt,
  fmtStamp,
  neonUsage,
  sizeHistory,
  snapshot,
  tableSizes,
} from "../data";
import { Figures, Loading, Section, Status, TitleRow } from "../ui";

export default function DatabasePage() {
  return (
    <Suspense fallback={<Loading title="Database" />}>
      <Database />
    </Suspense>
  );
}

const hours = (s: number) => `${(s / 3600).toFixed(1)} h`;
const MB = 1024 * 1024;

async function Database() {
  await requireAdmin();
  const [size, neon, tables, activity, branch] = await Promise.all([
    dbSize(),
    neonUsage(),
    tableSizes(6),
    dbActivity(),
    currentBranch(),
  ]);
  const usage = neon && neon !== "no-key" ? neon : null;
  await snapshot(size, usage);
  const history = await sizeHistory(30);

  const { stats } = activity;
  const hit = Number(stats.hit);
  const read = Number(stats.read);
  const cacheRatio = hit + read > 0 ? (hit / (hit + read)) * 100 : null;
  const limit = usage?.project.branch_logical_size_limit_bytes ?? null;

  return (
    <>
      <TitleRow
        title="Database"
        line={`Neon Postgres ${activity.version}. ${limit ? `${fmtBytes(size)} of the ${fmtBytes(limit)} branch limit used.` : `${fmtBytes(size)} stored.`}`}
      />
      {neon === "no-key" && (
        <p className="notice">
          Compute hours, data transfer and the per-branch table come from the
          Neon API. Add a <code>NEON_API_KEY</code> environment variable on
          Vercel (Neon Console → Account settings → API keys) to show them.
        </p>
      )}
      {neon === null && (
        <p className="notice">
          The Neon API did not answer, so its usage numbers are missing. The
          rest is live.
        </p>
      )}
      <div className="grid">
        <Figures
          items={[
            {
              label: "Database size",
              value: fmtBytes(size),
              sub: limit ? `of ${fmtBytes(limit)}` : undefined,
              lead: true,
            },
            // Without NEON_API_KEY these two have no source; the notice above says how to add one.
            ...(usage
              ? [
                  {
                    label: "Compute this month",
                    value: hours(usage.project.compute_time_seconds),
                    sub: `${hours(usage.project.active_time_seconds)} active, all branches`,
                  },
                  {
                    label: "Data transfer this month",
                    value: fmtBytes(usage.project.data_transfer_bytes),
                    sub: "out of Neon, all branches",
                  },
                ]
              : []),
            {
              label: "Cache hit rate",
              value: cacheRatio === null ? "—" : `${cacheRatio.toFixed(1)}%`,
              sub: stats.stats_reset
                ? `since ${fmtStamp(stats.stats_reset)}`
                : "since the compute started",
            },
          ]}
        />

        <Section
          title="Size over time"
          meta="One reading a day, taken when this page opens"
          className="span-8"
        >
          <Line
            data={history.map((d) => ({
              key: d.day,
              label: fmtDay(d.day),
              value: d.size === null ? 0 : Number(d.size) / MB,
              missing: d.size === null,
              tip:
                d.size === null
                  ? `${fmtDay(d.day)}: no reading`
                  : `${fmtDay(d.day)}: ${fmtBytes(Number(d.size))}`,
            }))}
            format={(v) => `${+v.toFixed(2)} MB`}
            caption="Database size per day, last 30 days"
          />
          {limit && (
            <div style={{ marginTop: 8 }}>
              <Plan
                used={size}
                limit={limit}
                format={fmtBytes}
                label="Database size against the branch limit"
              />
            </div>
          )}
        </Section>

        <Section
          title="Largest tables"
          meta="Data and indexes"
          className="span-4"
        >
          <BarList
            rows={tables.map((t) => ({
              label: t.name,
              value: Number(t.bytes),
              display: fmtBytes(Number(t.bytes)),
              sub: `${fmtInt(Number(t.live_rows))} ${Number(t.live_rows) === 1 ? "row" : "rows"}`,
            }))}
            empty="No tables yet."
          />
        </Section>

        <Section
          title="Activity"
          meta="This compute's counters"
          className={usage ? "span-5" : "span-12"}
        >
          <div className={usage ? undefined : "kv-pair"}>
            <div>
              <dl className="kv">
                <dt>Transactions committed</dt>
                <dd>{fmtInt(Number(stats.commits))}</dd>
                <dt>Transactions rolled back</dt>
                <dd>{fmtInt(Number(stats.rollbacks))}</dd>
                <dt>Rows inserted</dt>
                <dd>{fmtInt(Number(stats.inserted))}</dd>
                <dt>Rows updated</dt>
                <dd>{fmtInt(Number(stats.updated))}</dd>
                <dt>Rows deleted</dt>
                <dd>{fmtInt(Number(stats.deleted))}</dd>
                <dt>Deadlocks</dt>
                <dd>{fmtInt(Number(stats.deadlocks))}</dd>
              </dl>
            </div>
            <div>
              <h3 className="subhead">Connections now</h3>
              <dl className="kv">
                {activity.connections.map((c) => (
                  <div key={c.state} style={{ display: "contents" }}>
                    <dt>{c.state[0].toUpperCase() + c.state.slice(1)}</dt>
                    <dd>{fmtInt(c.n)}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>
        </Section>

        {usage && (
          <Section
            title="Branches"
            meta={`Billing period from ${fmtDay(usage.project.consumption_period_start.slice(0, 10))}`}
            className="span-7"
          >
            {
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Branch</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead className="num">Size</TableHead>
                    <TableHead className="num">Compute</TableHead>
                    <TableHead className="num">Active</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {usage.branches.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell>
                        {b.name}
                        <span className="sub">
                          {b.default ? "Default branch" : "Branch"}
                          {b.id === branch.id ? " · this site" : ""}
                        </span>
                      </TableCell>
                      <TableCell>
                        <Status>{b.current_state}</Status>
                      </TableCell>
                      <TableCell className="num">
                        {fmtBytes(b.logical_size ?? 0)}
                      </TableCell>
                      <TableCell className="num">
                        {hours(b.compute_time_seconds ?? 0)}
                      </TableCell>
                      <TableCell className="num">
                        {hours(b.active_time_seconds ?? 0)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            }
          </Section>
        )}
      </div>
    </>
  );
}
