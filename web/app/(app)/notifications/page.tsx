import type { Metadata } from "next";
import Link from "next/link";
import { ReadAll } from "@/components/news";
import { Head, Page, Waiting } from "@/components/page";
import { Status } from "@/components/status";
import { fmtAgo } from "@/lib/format";
import { notifications } from "@/lib/notifications";
import { requireUser } from "@/lib/user";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <Page>
      <Head title="Notifications">
        What reached you, newest first. Choose what does on{" "}
        <Link href="/account#notifications" className="link">
          your account page
        </Link>
        .
      </Head>
      <Waiting>
        <List />
      </Waiting>
    </Page>
  );
}

const KIND: Record<string, string> = {
  announcement: "Announcement",
  contest: "Contest",
  answer: "Answer",
  reply: "Forum",
  news: "News",
};

async function List() {
  const me = await requireUser();
  const all = await notifications(me);
  if (all.length === 0)
    return (
      <p className="empty">
        <strong>Nothing yet.</strong>
        Announcements during a contest, results, answers to your questions and
        replies in the forum arrive here.
      </p>
    );
  return (
    <>
      <ReadAll fresh={all.some((n) => !n.read_at)} />
      <ul className="thread notes">
        {all.map((n) => (
          <li key={n.id} data-new={n.read_at ? undefined : ""}>
            <p className="row small muted num" style={{ gap: "2px 14px" }}>
              {n.read_at ? (
                <span>{KIND[n.kind]}</span>
              ) : (
                <Status tone="ok">{KIND[n.kind]}</Status>
              )}
              <span>{fmtAgo(n.at)}</span>
            </p>
            <p>
              <Link
                href={n.href}
                className="row-link"
                transitionTypes={["forward"]}
              >
                {n.text}
              </Link>
            </p>
          </li>
        ))}
      </ul>
    </>
  );
}
