import { notFound } from "next/navigation";
import { Section } from "@/components/page";
import { AnswerForm, WriteForm } from "@/components/questions";
import { Refresh } from "@/components/refresh";
import { Status } from "@/components/status";
import { Tab } from "@/components/tab";
import { fmtStamp } from "@/lib/format";
import {
  type Clarification,
  clarifications,
  contest,
  contestProblems,
  entry,
  phase,
} from "@/lib/play";
import { requireUser } from "@/lib/user";

type Props = PageProps<"/contests/[id]/questions">;

export default function QuestionsPage(props: Props) {
  return (
    <Tab>
      <Questions {...props} />
    </Tab>
  );
}

async function Questions({ params }: Props) {
  const me = await requireUser();
  const c = await contest((await params).id);
  if (!c) notFound();
  const at = phase(c);
  const [all, who, problems] = await Promise.all([
    clarifications(me, c.id),
    entry(me, c),
    // Before the start the titles are a secret too.
    at === "upcoming" && !me.isSetter ? [] : contestProblems(me, c),
  ]);
  const options = problems.map((p) => ({
    id: p.id,
    title: `${p.letter}. ${p.title}`,
  }));
  const open = me.isSetter ? all.filter((q) => !q.answered_at) : [];
  const rest = me.isSetter ? all.filter((q) => q.answered_at) : all;
  const canWrite = me.isSetter || (at === "running" && who.who !== null);
  return (
    <>
      {at === "running" && <Refresh />}
      <div className="split">
        <div className="stack" style={{ gap: 40 }}>
          {open.length > 0 && (
            <Section title="Waiting for an answer" meta={open.length}>
              <ul className="thread">
                {open.map((q) => (
                  <Question key={q.id} q={q} setter />
                ))}
              </ul>
            </Section>
          )}
          <Section title={me.isSetter ? "Answered and announced" : "Questions"}>
            {rest.length === 0 ? (
              <p className="empty">
                <strong>Nothing here yet.</strong>
                {me.isSetter
                  ? "Your announcements and answers show here."
                  : "Announcements, answers for everyone and your own questions show here."}
              </p>
            ) : (
              <ul className="thread">
                {rest.map((q) => (
                  <Question key={q.id} q={q} setter={me.isSetter} />
                ))}
              </ul>
            )}
          </Section>
        </div>
        <aside>
          {canWrite ? (
            <Section
              title={me.isSetter ? "Tell everyone" : "Ask a question"}
              panel
            >
              <WriteForm
                contestId={c.id}
                problems={options}
                setter={me.isSetter}
              />
            </Section>
          ) : (
            <p className="muted small">
              {at === "upcoming"
                ? "You can ask questions once the contest starts."
                : at === "running"
                  ? "Only people on a team in this contest can ask."
                  : "The contest is over, so questions are closed."}
            </p>
          )}
        </aside>
      </div>
    </>
  );
}

function Question({ q, setter }: { q: Clarification; setter: boolean }) {
  const about = q.task_title ?? "The contest";
  return (
    <li>
      <p className="row small muted num" style={{ gap: "2px 14px" }}>
        <span>{about}</span>
        {q.question && q.who && <span>{q.who}</span>}
        <span>{fmtStamp(q.asked_at)}</span>
        {q.question === null ? (
          <Status tone="warn">Announcement</Status>
        ) : (
          !q.answered_at && !setter && <Status busy>Waiting</Status>
        )}
      </p>
      {q.question && <p style={{ fontWeight: 600 }}>{q.question}</p>}
      {/* An announcement or an answer; a setter can still change an answer. */}
      {setter && q.question !== null ? (
        <AnswerForm id={q.id} answer={q.answer} isPublic={q.public} />
      ) : (
        q.answer && <p>{q.answer}</p>
      )}
      {!setter && q.mine && q.answer && !q.public && (
        <p className="small muted">Only you can see this answer.</p>
      )}
    </li>
  );
}
