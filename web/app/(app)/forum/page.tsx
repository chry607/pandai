import type { Metadata } from "next";
import Link from "next/link";
import { Head, Page, Waiting } from "@/components/page";
import { Tabs } from "@/components/tabs";
import { ThreadList } from "@/components/threads";
import { closedFor, type Kind, KINDS, PER_PAGE, threads } from "@/lib/forum";
import { contest, problem } from "@/lib/play";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Forum" };

type Props = PageProps<"/forum">;

export default function ForumPage(props: Props) {
  return (
    <Page>
      <Head
        title="Forum"
        actions={
          <Link
            href="/forum/new"
            className="button primary"
            transitionTypes={["forward"]}
          >
            New thread
          </Link>
        }
      >
        Ask, explain how you solved something, and read what the problem setters
        have to say.
      </Head>
      <Waiting>
        <Threads {...props} />
      </Waiting>
    </Page>
  );
}

const one = (v: string | string[] | undefined) =>
  typeof v === "string" && v ? v : undefined;

async function Threads({ searchParams }: Props) {
  const me = await requireUser();
  const sp = await searchParams;
  const kind = one(sp.kind);
  const page = Math.max(1, Math.min(1000, Number(one(sp.page)) || 1));
  const [p, c, closed] = await Promise.all([
    one(sp.problem) && problem(me, one(sp.problem) ?? ""),
    one(sp.contest) && contest(one(sp.contest) ?? ""),
    closedFor(me),
  ]);
  const filter = {
    kind: kind && Object.hasOwn(KINDS, kind) ? (kind as Kind) : undefined,
    task: p ? p.id : undefined,
    contest: c ? c.id : undefined,
  };
  // One more than a page holds tells whether there are older ones.
  const rows = await threads(me, filter, PER_PAGE + 1, (page - 1) * PER_PAGE);
  const href = (more: { kind?: string; page?: number }) => {
    const q = new URLSearchParams();
    const k = "kind" in more ? more.kind : filter.kind;
    if (k) q.set("kind", k);
    if (filter.task) q.set("problem", filter.task);
    if (filter.contest) q.set("contest", filter.contest);
    if (more.page && more.page > 1) q.set("page", String(more.page));
    return `/forum${q.size ? `?${q}` : ""}`;
  };
  return (
    <div className="stack" style={{ gap: 22 }}>
      {closed && <p className="note">{closed}</p>}
      <Tabs
        label="Kind of post"
        current={href({ kind: filter.kind })}
        items={[
          { href: href({ kind: undefined }), label: "All" },
          ...Object.entries(KINDS).map(([k, label]) => ({
            href: href({ kind: k }),
            label: k === "announcement" ? label : `${label}s`,
          })),
        ]}
      />
      {(p || c) && (
        <p className="small muted">
          Only about{" "}
          {[p && p.title, c && c.title].filter(Boolean).join(" and ")}.{" "}
          <Link
            href={filter.kind ? `/forum?kind=${filter.kind}` : "/forum"}
            className="link"
          >
            Show everything
          </Link>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="empty">
          <strong>Nothing here yet.</strong>
          Start the first thread: a question counts as much as an answer.
        </p>
      ) : (
        <ThreadList rows={rows.slice(0, PER_PAGE)} />
      )}
      {(page > 1 || rows.length > PER_PAGE) && (
        <p className="row between">
          {page > 1 ? (
            <Link href={href({ page: page - 1 })} className="link">
              Newer
            </Link>
          ) : (
            <span />
          )}
          {rows.length > PER_PAGE && (
            <Link href={href({ page: page + 1 })} className="link">
              Older
            </Link>
          )}
        </p>
      )}
    </div>
  );
}
