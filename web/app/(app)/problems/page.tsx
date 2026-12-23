import type { Metadata } from "next";
import { Head, Page, Waiting } from "@/components/page";
import { PracticeTable } from "@/components/practice-table";
import { plural } from "@/lib/format";
import { problems } from "@/lib/play";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Problems" };

export default function ProblemsPage() {
  return (
    <Page>
      <Head title="Problems">
        Practise on your own computer: the hidden inputs come to you, your
        outputs go to the judge for a score.
      </Head>
      <Waiting>
        <List />
      </Waiting>
    </Page>
  );
}

async function List() {
  const me = await requireUser();
  const rows = await problems(me);
  if (rows.length === 0)
    return (
      <p className="empty">
        <strong>No problems are open for practice yet.</strong>
        They appear here once a coach opens one, or when a contest that used
        them is final.
      </p>
    );
  const tried = rows.filter((p) => p.runs > 0).length;
  return (
    <section aria-label="Problems" className="section">
      <div className="section-head">
        <p className="meta">
          {plural(rows.length, "problem")}, {tried} tried
        </p>
      </div>
      <PracticeTable rows={rows} setter={me.isSetter} />
    </section>
  );
}
