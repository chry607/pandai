import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Head, Page, Section, Waiting } from "@/components/page";
import { closedFor, KINDS, OFFICIAL_KINDS, thread } from "@/lib/forum";
import { contests, problems } from "@/lib/play";
import { requireUser } from "@/lib/user";
import { ThreadForm } from "../forms";

export const metadata: Metadata = { title: "Write in the forum" };

type Props = PageProps<"/forum/new">;

export default function NewThreadPage(props: Props) {
  return (
    <Page>
      <Head
        title="Write in the forum"
        back={{ href: "/forum", label: "Forum" }}
      />
      <Waiting>
        <Form {...props} />
      </Waiting>
    </Page>
  );
}

async function Form({ searchParams }: Props) {
  const me = await requireUser();
  const sp = await searchParams;
  const one = (v: string | string[] | undefined) =>
    typeof v === "string" ? v : "";
  const old = sp.edit ? await thread(me, one(sp.edit)) : null;
  if (old === undefined || old?.deleted) notFound();
  if (old && old.author.id !== me.id && !me.isSetter) notFound();
  const [closed, all, events] = await Promise.all([
    closedFor(me),
    problems(me),
    contests(),
  ]);
  if (closed)
    return (
      <p className="empty">
        <strong>{closed}</strong>
        ICAIC lets nobody discuss a contest while it is on. Come back after it.
      </p>
    );
  return (
    <div className="split">
      <ThreadForm
        values={{
          id: old?.id,
          title: old?.title ?? "",
          body: old?.body ?? "",
          kind: old?.kind ?? (one(sp.kind) || "discussion"),
          task: old ? (old.task_id ?? "") : one(sp.problem),
          contest: old ? (old.contest_id ?? "") : one(sp.contest),
        }}
        kinds={(Object.keys(KINDS) as (keyof typeof KINDS)[])
          .filter((k) => me.isSetter || !OFFICIAL_KINDS.includes(k))
          .map((k) => ({
            id: k,
            title:
              k === "announcement" ? "News, which tells everybody" : KINDS[k],
          }))}
        problems={all.map((p) => ({ id: p.id, title: p.title }))}
        contests={events.map((c) => ({ id: c.id, title: c.title }))}
      />
      <aside className="stack">
        <Section title="Worth knowing">
          <ul className="bullets small muted">
            <li>
              A solution belongs to its problem: choose the kind “Solution” and
              the problem, and it shows on that problem’s page behind a cover.
            </li>
            <li>
              Say what you tried and what happened. Code and scores help more
              than a screenshot.
            </li>
            <li>The forum is read-only while a contest runs.</li>
          </ul>
        </Section>
      </aside>
    </div>
  );
}
