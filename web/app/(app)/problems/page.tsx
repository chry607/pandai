import type { Metadata } from "next";
import { Head, Page, Waiting } from "@/components/page";
import { PracticeHead, PracticeRow } from "@/components/practice-table";
import { problems } from "@/lib/play";
import { TOPICS } from "@/lib/syllabus";
import { requireUser } from "@/lib/user";
import { ProblemFilter } from "./filter";

export const metadata: Metadata = { title: "Problems" };

export default function ProblemsPage(props: PageProps<"/problems">) {
  return (
    <Page>
      <Head title="Problems">
        Practise on your own computer: the hidden inputs come to you, your
        outputs go to the judge for a score. Reach the reference mark and a
        problem is cleared.
      </Head>
      <Waiting>
        <List {...props} />
      </Waiting>
    </Page>
  );
}

async function List({ searchParams }: PageProps<"/problems">) {
  const me = await requireUser();
  const [rows, sp] = await Promise.all([problems(me), searchParams]);
  const topic =
    typeof sp.topic === "string" && TOPICS.has(sp.topic) ? sp.topic : "";
  if (rows.length === 0)
    return (
      <p className="empty">
        <strong>No problems are open for practice yet.</strong>
        They appear here once a coach opens one, or when a contest that used
        them is final.
      </p>
    );
  return (
    <ProblemFilter
      key={topic}
      topic={topic}
      head={<PracticeHead setter={me.isSetter} />}
      items={rows.map((p) => ({
        id: p.id,
        title: p.title,
        topics: p.topics,
        difficulty: p.difficulty,
        runs: p.runs,
        cleared: p.cleared,
        saved: p.saved,
        row: <PracticeRow key={p.id} p={p} setter={me.isSetter} />,
      }))}
    />
  );
}
