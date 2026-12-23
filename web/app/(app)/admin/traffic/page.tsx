import type { Metadata } from "next";
import { BarList, Days } from "@/components/charts";
import { Figures, Head, Page, Section, Waiting } from "@/components/page";
import { Tabs } from "@/components/tabs";
import { requireAdmin } from "@/lib/admin";
import { fmtChange, fmtInt, plural } from "@/lib/format";
import { topBy, visitsPerDay, visitTotals } from "../data";

export const metadata: Metadata = { title: "Traffic" };

const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" });
const DEVICE: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Phone",
  tablet: "Tablet",
};
const RANGES = [7, 30, 90];

export default function TrafficPage(props: PageProps<"/admin/traffic">) {
  return (
    <Page>
      <Head title="Traffic">
        Who opens the site. A visit is one person on one day; admin pages are
        not counted.
      </Head>
      <Waiting>
        <Traffic {...props} />
      </Waiting>
    </Page>
  );
}

async function Traffic({ searchParams }: PageProps<"/admin/traffic">) {
  await requireAdmin();
  const asked = Number((await searchParams).days);
  const days = RANGES.includes(asked) ? asked : 30;
  const [perDay, totals, pages, referrers, countries, devices] =
    await Promise.all([
      visitsPerDay(days),
      visitTotals(days),
      topBy("path", days, 8),
      topBy("referrer_host", days, 8),
      topBy("country", days, 8),
      topBy("device", days, 3),
    ]);
  const href = (d: number) => `/admin/traffic?days=${d}`;
  return (
    <>
      <Tabs
        label="How far back"
        current={href(days)}
        items={RANGES.map((d) => ({ href: href(d), label: `${d} days` }))}
      />
      <Figures
        items={[
          {
            label: "Visits",
            value: fmtInt(totals.visits),
            sub: fmtChange(totals.visits, totals.prev_visits, days),
            lead: true,
          },
          {
            label: "Page views",
            value: fmtInt(totals.views),
            sub: fmtChange(totals.views, totals.prev_views, days),
          },
          {
            label: "Pages per visit",
            value: totals.visits
              ? (totals.views / totals.visits).toFixed(1)
              : "–",
          },
        ]}
      />
      <div className="split even">
        <Section title="Visits per day">
          <Days
            label={`Visits per day, last ${days} days`}
            format={fmtInt}
            data={perDay.map((d) => ({ day: d.day, value: d.visits }))}
          />
        </Section>
        <Section title="Page views per day">
          <Days
            label={`Page views per day, last ${days} days`}
            format={fmtInt}
            data={perDay.map((d) => ({ day: d.day, value: d.views }))}
          />
        </Section>
        <Section title="Pages" meta="Views">
          <BarList
            rows={pages.map((p) => ({
              label: p.key,
              value: p.views,
              display: fmtInt(p.views),
              sub: plural(p.visits, "visit"),
            }))}
            empty="No page views in this range."
          />
        </Section>
        <Section title="Sites that linked here" meta="Visits">
          <BarList
            rows={referrers.map((p) => ({
              label: p.key,
              value: p.visits,
              display: fmtInt(p.visits),
            }))}
            empty="No visit came from another site in this range."
          />
        </Section>
        <Section title="Countries" meta="Visits">
          <BarList
            rows={countries.map((p) => ({
              label: country(p.key),
              value: p.visits,
              display: fmtInt(p.visits),
            }))}
            empty="Vercel adds the country on the deployed site; visits on your own machine have none."
          />
        </Section>
        <Section title="Devices" meta="Visits">
          <BarList
            rows={devices.map((p) => ({
              label: DEVICE[p.key] ?? p.key,
              value: p.visits,
              display: fmtInt(p.visits),
            }))}
            empty="No visits in this range."
          />
        </Section>
      </div>
    </>
  );
}

function country(code: string) {
  try {
    return COUNTRY.of(code) ?? code;
  } catch {
    return code;
  }
}
