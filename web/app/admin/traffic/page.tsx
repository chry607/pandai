import { Suspense } from "react";
import { requireAdmin } from "@/lib/admin";
import { BarList, Columns } from "../charts";
import {
  fmtChange,
  fmtDay,
  fmtInt,
  plural,
  topBy,
  visitTotals,
  visitsPerDay,
} from "../data";
import {
  Figures,
  Loading,
  RangePicker,
  Section,
  TitleRow,
  parseDays,
} from "../ui";

const COUNTRY = new Intl.DisplayNames(["en"], { type: "region" });
const DEVICE: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Phone",
  tablet: "Tablet",
};

export default function TrafficPage(props: PageProps<"/admin/traffic">) {
  return (
    <Suspense fallback={<Loading title="Traffic" />}>
      <Traffic searchParams={props.searchParams} />
    </Suspense>
  );
}

async function Traffic({
  searchParams,
}: {
  searchParams: PageProps<"/admin/traffic">["searchParams"];
}) {
  await requireAdmin();
  const days = parseDays((await searchParams).days);
  const [perDay, totals, pages, referrers, countries, devices] =
    await Promise.all([
      visitsPerDay(days),
      visitTotals(days),
      topBy("path", days, 8),
      topBy("referrer_host", days, 8),
      topBy("country", days, 8),
      topBy("device", days, 3),
    ]);
  const vs = ` vs the ${days} days before`;
  const labelEvery = days === 7 ? 1 : days === 30 ? 7 : 14;
  const visitors = totals.visits;
  const perVisit = visitors ? totals.views / visitors : 0;

  return (
    <>
      <TitleRow
        title="Traffic"
        line={`Visits to the public site in the last ${days} days. Admin pages are not counted.`}
      >
        <RangePicker days={days} path="/admin/traffic" />
      </TitleRow>
      <div className="grid">
        <Figures
          items={[
            {
              label: "Visits",
              value: fmtInt(totals.visits),
              sub: fmtChange(totals.visits, totals.prev_visits)?.concat(vs),
              lead: true,
            },
            {
              label: "Page views",
              value: fmtInt(totals.views),
              sub: fmtChange(totals.views, totals.prev_views)?.concat(vs),
            },
            {
              label: "Pages per visit",
              value: visitors ? perVisit.toFixed(1) : "0.0",
            },
          ]}
        />
        <Section
          title="Visits per day"
          meta="A visit is one person on one day"
          className="span-6"
        >
          <Columns
            data={perDay.map((d) => ({
              key: d.day,
              label: fmtDay(d.day),
              value: d.visits,
              tip: `${fmtDay(d.day)}: ${plural(d.visits, "visit")}`,
            }))}
            format={fmtInt}
            labelEvery={labelEvery}
            caption={`Visits per day, last ${days} days`}
          />
        </Section>
        <Section
          title="Page views per day"
          meta="Every page opened"
          className="span-6"
        >
          <Columns
            data={perDay.map((d) => ({
              key: d.day,
              label: fmtDay(d.day),
              value: d.views,
              tip: `${fmtDay(d.day)}: ${plural(d.views, "page view")}`,
            }))}
            format={fmtInt}
            labelEvery={labelEvery}
            caption={`Page views per day, last ${days} days`}
          />
        </Section>
        <Section title="Pages" className="span-6">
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
        <Section
          title="Came from"
          meta="Other sites that linked here"
          className="span-6"
        >
          <BarList
            rows={referrers.map((p) => ({
              label: p.key,
              value: p.visits,
              display: plural(p.visits, "visit"),
            }))}
            empty="No visits came from another site in this range."
          />
        </Section>
        <Section title="Countries" className="span-6">
          <BarList
            rows={countries.map((p) => ({
              label: safeCountry(p.key),
              value: p.visits,
              display: plural(p.visits, "visit"),
            }))}
            empty="No country data yet. Vercel adds it on deployed sites; local visits have none."
          />
        </Section>
        <Section title="Devices" className="span-6">
          <BarList
            rows={devices.map((p) => ({
              label: DEVICE[p.key] ?? p.key,
              value: p.visits,
              display: plural(p.visits, "visit"),
            }))}
            empty="No visits in this range."
          />
        </Section>
      </div>
    </>
  );
}

function safeCountry(code: string) {
  try {
    return COUNTRY.of(code) ?? code;
  } catch {
    return code;
  }
}
