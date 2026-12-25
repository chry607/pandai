import type { Metadata } from "next";
import Link from "next/link";
import { Live } from "@/components/live";
import { Head, Page, Waiting } from "@/components/page";
import { SubmissionsTable } from "@/components/submissions";
import { Tabs } from "@/components/tabs";
import { plural } from "@/lib/format";
import { submissions } from "@/lib/play";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Submissions" };

const LIMIT = 200;

export default function SubmissionsPage(props: PageProps<"/submissions">) {
  return (
    <Page>
      <Head title="Submissions">
        Every practice run and contest submission, newest first.
      </Head>
      <Waiting>
        <List {...props} />
      </Waiting>
    </Page>
  );
}

async function List({ searchParams }: PageProps<"/submissions">) {
  const me = await requireUser();
  const sp = await searchParams;
  const everyone = me.isSetter && sp.who === "all";
  const practice = sp.in === "practice";
  const rows = await submissions(
    me,
    { all: everyone, contestId: practice ? null : undefined },
    LIMIT,
  );
  const shown = sp.in === "contests" ? rows.filter((s) => s.contest_id) : rows;
  const href = (where: string) => {
    const q = new URLSearchParams();
    if (where) q.set("in", where);
    if (everyone) q.set("who", "all");
    return `/submissions${q.size ? `?${q}` : ""}`;
  };
  const where = practice ? "practice" : sp.in === "contests" ? "contests" : "";
  return (
    <div className="stack" style={{ gap: 22 }}>
      <Live rows={shown} />
      <Tabs
        label="Which submissions"
        current={href(where)}
        items={[
          { href: href(""), label: "All" },
          { href: href("practice"), label: "Practice" },
          { href: href("contests"), label: "Contests" },
        ]}
      />
      <div className="row between small muted num">
        <span>
          {shown.length === LIMIT
            ? `The latest ${LIMIT}`
            : plural(shown.length, "submission")}
        </span>
        {me.isSetter && (
          <Link
            href={`/submissions${where || !everyone ? "?" : ""}${new URLSearchParams(
              {
                ...(where && { in: where }),
                ...(!everyone && { who: "all" }),
              },
            )}`}
            className="link"
          >
            {everyone ? "Show only mine" : "Show everyone’s"}
          </Link>
        )}
      </div>
      {shown.length === 0 ? (
        <p className="empty">
          <strong>Nothing here yet.</strong>
          Practise a problem or join a contest, and each result shows here.
        </p>
      ) : (
        <SubmissionsTable rows={shown} problem place who={everyone} />
      )}
    </div>
  );
}
