import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bones, Head, Page, Section, Waiting } from "@/components/page";
import { Prose } from "@/components/prose";
import { Status } from "@/components/status";
import { Avatar, Who } from "@/components/who";
import { fmtAgo, fmtStamp, plural } from "@/lib/format";
import { closedFor, KINDS, type Post, replies, thread } from "@/lib/forum";
import { titleOf } from "@/lib/rating";
import { requireUser, type User } from "@/lib/user";
import { PostFrame, ReplyForm, ThreadSwitches } from "../forms";

type Props = PageProps<"/forum/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const me = await requireUser();
  return { title: (await thread(me, (await params).id))?.title ?? "Forum" };
}

export default function ThreadPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Thread {...props} />
      </Waiting>
    </Page>
  );
}

async function Thread({ params }: Props) {
  const me = await requireUser();
  const t = await thread(me, (await params).id);
  if (!t || t.deleted) notFound();
  const [answers, closed] = await Promise.all([
    replies(me, t.id),
    closedFor(me),
  ]);
  const open = !closed && (!t.locked || me.isSetter);
  return (
    <>
      <Head
        title={t.title}
        back={{ href: "/forum", label: "Forum" }}
        actions={me.isSetter && <ThreadSwitches {...t} />}
      >
        <span className="row" style={{ gap: "4px 16px" }}>
          <span>{KINDS[t.kind]}</span>
          {t.task_id && (
            <span>
              about{" "}
              <Link href={`/problems/${t.task_id}`} className="link">
                {t.task_title}
              </Link>
            </span>
          )}
          {t.contest_id && (
            <span>
              about{" "}
              <Link href={`/contests/${t.contest_id}`} className="link">
                {t.contest_title}
              </Link>
            </span>
          )}
          {!t.open && <Status tone="warn">Students can’t see this yet</Status>}
          {t.locked && <Status>Closed to replies</Status>}
        </span>
      </Head>
      <div className="posts">
        <Entry me={me} p={t} open={open} />
      </div>
      <Section title={plural(answers.length, "reply", "replies")}>
        {answers.length > 0 && (
          <div className="posts" style={{ marginBottom: 34 }}>
            {answers.map((p) => (
              <Entry key={p.id} me={me} p={p} open={open} />
            ))}
          </div>
        )}
        {open ? (
          <ReplyForm thread={t.id} />
        ) : (
          <p className="muted">
            {closed ?? "A problem setter closed this thread to new replies."}
          </p>
        )}
      </Section>
    </>
  );
}

function Entry({ me, p, open }: { me: User; p: Post; open: boolean }) {
  const { author } = p;
  const mine = author.id === me.id;
  return (
    <article className="post" id={`p${p.id}`}>
      <Avatar p={author} size={40} />
      <div className="stack" style={{ gap: 12 }}>
        <header>
          <Who p={author} />
          <span className="muted small num">
            {author.role !== "student"
              ? "Problem setter"
              : author.rating !== null &&
                `${titleOf(author.rating)}, ${author.rating}`}
          </span>
          <a
            href={`#p${p.id}`}
            className="muted small num"
            title={fmtStamp(p.created_at)}
          >
            {fmtAgo(p.created_at)}
            {p.edited_at && ", edited"}
          </a>
        </header>
        <PostFrame
          id={p.id}
          body={p.body}
          thread={p.root_id === null}
          likes={p.likes}
          liked={p.liked}
          mine={mine}
          may={mine || me.isSetter}
          open={open}
          answerTo={author.handle}
        >
          <Prose text={p.body} people />
        </PostFrame>
      </div>
    </article>
  );
}
