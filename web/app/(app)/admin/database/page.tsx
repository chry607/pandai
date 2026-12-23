import type { Metadata } from "next";
import { BarList, Days, Meter } from "@/components/charts";
import {
  Facts,
  Figures,
  Head,
  Page,
  Section,
  Waiting,
} from "@/components/page";
import { currentBranch, requireAdmin } from "@/lib/admin";
import { fmtBytes, fmtDay, fmtInt, fmtStamp, plural } from "@/lib/format";
import {
  dbActivity,
  dbSize,
  neonUsage,
  sizeHistory,
  snapshot,
  tableSizes,
} from "../data";

export const metadata: Metadata = { title: "Database" };

const hours = (s: number) => `${(s / 3600).toFixed(1)} h`;

export default function DatabasePage() {
  return (
    <Page>
      <Head title="Database">
        Neon Postgres holds accounts, problems, contests and every result.
      </Head>
      <Waiting>
        <Database />
      </Waiting>
    </Page>
  );
}

async function Database() {
  await requireAdmin();
  const [size, neon, tables, { stats, connections, version }, branch] =
    await Promise.all([
      dbSize(),
      neonUsage(),
      tableSizes(8),
      dbActivity(),
      currentBranch(),
    ]);
  const usage = neon && neon !== "no-key" ? neon : null;
  await snapshot(size, usage);
  const history = await sizeHistory(30);
  const hit = Number(stats.hit);
  const looked = hit + Number(stats.read);
  const limit = usage?.project.branch_logical_size_limit_bytes;
  return (
    <>
      <Figures
        items={[
          {
            label: `Size, ${branch.name}`,
            value: fmtBytes(size),
            sub: `Postgres ${version}`,
            lead: true,
          },
          // Without NEON_API_KEY these two have no source; the note below says how to add one.
          ...(usage
            ? [
                {
                  label: "Compute this month",
                  value: hours(usage.project.compute_time_seconds),
                  sub: `${hours(usage.project.active_time_seconds)} active, all branches`,
                },
                {
                  label: "Sent out this month",
                  value: fmtBytes(usage.project.data_transfer_bytes),
                  sub: "all branches",
                },
              ]
            : []),
          {
            label: "Read from memory",
            value: looked ? `${((hit / looked) * 100).toFixed(1)}%` : "–",
            sub: stats.stats_reset
              ? `since ${fmtStamp(stats.stats_reset)}`
              : "since it last started",
          },
        ]}
      />
      {limit ? (
        <Meter
          label="Neon’s limit for one branch"
          used={size}
          limit={limit}
          format={fmtBytes}
        />
      ) : (
        <p className="note">
          {neon === "no-key" ? (
            <>
              Compute hours, data sent out and the table of branches come from
              Neon’s API. Add <code>NEON_API_KEY</code> on Vercel (Neon Console,
              Account settings, API keys) to see them.
            </>
          ) : (
            "Neon’s API did not answer, so its numbers are missing. The rest is live."
          )}
        </p>
      )}
      <Section title="Size" meta="Measured when an admin opens this page">
        <Days
          line
          whole={false}
          label="Database size per day, last 30 days"
          format={(v) => `${+v.toFixed(2)} MB`}
          data={history.map((d) => ({
            day: d.day,
            value: d.size === null ? null : Number(d.size) / 1024 ** 2,
          }))}
        />
      </Section>
      <div className="split even">
        <Section title="Largest tables" meta="With their indexes">
          <BarList
            rows={tables.map((t) => ({
              label: t.name,
              value: Number(t.bytes),
              display: fmtBytes(Number(t.bytes)),
              sub: plural(Number(t.live_rows), "row"),
            }))}
            empty="No tables yet."
          />
        </Section>
        <div className="stack">
          <Section title="Activity" meta="Counted since it last started">
            <Facts
              items={[
                ["Transactions committed", fmtInt(Number(stats.commits))],
                ["Transactions rolled back", fmtInt(Number(stats.rollbacks))],
                ["Rows inserted", fmtInt(Number(stats.inserted))],
                ["Rows updated", fmtInt(Number(stats.updated))],
                ["Rows deleted", fmtInt(Number(stats.deleted))],
                ["Deadlocks", fmtInt(Number(stats.deadlocks))],
              ]}
            />
          </Section>
          <Section title="Connections now">
            <Facts
              items={connections.map((c) => [
                c.state[0].toUpperCase() + c.state.slice(1),
                fmtInt(c.n),
              ])}
            />
          </Section>
        </div>
      </div>
      {usage && (
        <Section
          title="Branches"
          meta={`Billing period from ${fmtDay(usage.project.consumption_period_start.slice(0, 10))}`}
        >
          <table className="table fold num">
            <thead>
              <tr>
                <th scope="col">Branch</th>
                <th scope="col">State</th>
                <th scope="col" className="num">
                  Compute
                </th>
                <th scope="col" className="num">
                  Active
                </th>
                <th scope="col" className="num">
                  Size
                </th>
              </tr>
            </thead>
            <tbody>
              {usage.branches.map((b) => (
                <tr key={b.id}>
                  <td data-m="main">
                    {b.name}
                    {b.id === branch.id && (
                      <span className="sub">this site’s</span>
                    )}
                  </td>
                  <td>{b.current_state}</td>
                  <td className="num">{hours(b.compute_time_seconds ?? 0)}</td>
                  <td className="num">{hours(b.active_time_seconds ?? 0)}</td>
                  <td className="num" data-m="value">
                    {fmtBytes(b.logical_size ?? 0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </>
  );
}
