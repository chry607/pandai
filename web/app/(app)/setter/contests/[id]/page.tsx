import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import {
  Bones,
  Figures,
  Head,
  Page,
  Section,
  Waiting,
} from "@/components/page";
import { PhaseWord, schedule, shape } from "@/components/phase";
import { Refresh } from "@/components/refresh";
import { Status } from "@/components/status";
import { SubmissionsTable } from "@/components/submissions";
import { Tabs } from "@/components/tabs";
import {
  clarifications,
  type Contest,
  contest,
  contestProblems,
  phase,
  submissions,
} from "@/lib/play";
import { requireSetter } from "@/lib/setter";
import { deleteContest, reinstate, setOfficial } from "../actions";
import { choices, contestValues, participants, people } from "../data";
import { Disqualify } from "../disqualify";
import { ContestForm } from "../form";

type Props = PageProps<"/setter/contests/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireSetter();
  return { title: (await contest((await params).id))?.title ?? "Contest" };
}

export default function SetContestPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Manage {...props} />
      </Waiting>
    </Page>
  );
}

/** How many submissions the page starts with. */
const FEW = 15;

async function Manage({ params, searchParams }: Props) {
  const me = await requireSetter();
  const c = await contest((await params).id);
  if (!c) notFound();
  const at = phase(c);
  const [problems, subs, questions] = await Promise.all([
    contestProblems(me, c),
    submissions(me, { contestId: c.id, all: true }, 1000),
    clarifications(me, c.id),
  ]);
  const { p, all } = await searchParams;
  const list =
    typeof p === "string" ? subs.filter((s) => s.task_id === p) : subs;
  const shown = all ? list : list.slice(0, FEW);
  const href = (task?: string) =>
    `/setter/contests/${c.id}${task ? `?p=${task}` : ""}`;
  const open = questions.filter((q) => !q.answered_at).length;
  const settings = (
    <Section title="Settings">
      <Settings c={c} problems={problems.map((x) => x.id)} />
    </Section>
  );
  return (
    <>
      {at === "running" && <Refresh />}
      <Head
        title={c.title}
        back={{ href: "/setter/contests", label: "Set contests" }}
        actions={
          <>
            {subs.length === 0 && (
              <ActionButton
                action={deleteContest.bind(null, c.id)}
                label="Delete"
                busy="Deleting…"
                className="button plain"
                confirm={`Delete “${c.title}”? Nobody has submitted to it. This can’t be undone.`}
              />
            )}
            <Link
              href={`/contests/${c.id}/questions`}
              className="button"
              transitionTypes={["forward"]}
            >
              Questions{open > 0 && ` (${open} waiting)`}
            </Link>
            <Link
              href={`/contests/${c.id}`}
              className="button"
              transitionTypes={["forward"]}
            >
              Contest page
            </Link>
          </>
        }
      >
        <span className="row" style={{ gap: "4px 16px" }}>
          <PhaseWord c={c} />
          <span>{shape(c)}.</span>
          <span>{schedule(c)}</span>
        </span>
      </Head>
      {at === "upcoming" ? (
        <>
          {settings}
          <Participants c={c} />
        </>
      ) : (
        <>
          <Figures
            items={[
              {
                label: c.kind === "team" ? "Teams" : "Took part",
                value: c.participants,
              },
              { label: "Submissions", value: subs.length },
              {
                label: "Being graded",
                value: subs.filter((s) => s.status === "running").length,
                sub:
                  subs.some((s) => s.status === "queued") &&
                  `${subs.filter((s) => s.status === "queued").length} waiting`,
              },
            ]}
          />
          <Section title="Submissions" meta="Everyone’s, also after the freeze">
            <div className="stack" style={{ gap: 18 }}>
              {problems.length > 1 && (
                <Tabs
                  label="Which problem"
                  current={href(typeof p === "string" ? p : undefined)}
                  items={[
                    { href: href(), label: "All" },
                    ...problems.map((x) => ({
                      href: href(x.id),
                      label: `${x.letter}. ${x.title}`,
                    })),
                  ]}
                />
              )}
              {shown.length === 0 ? (
                <p className="muted small">None yet.</p>
              ) : (
                <SubmissionsTable rows={shown} who problem={!p} />
              )}
              {shown.length < list.length && (
                <p>
                  <Link
                    href={`${href(typeof p === "string" ? p : undefined)}${p ? "&" : "?"}all=1`}
                    scroll={false}
                    className="link small"
                  >
                    Show all {list.length}
                  </Link>
                </p>
              )}
            </div>
          </Section>
          <Participants c={c} />
          {settings}
        </>
      )}
    </>
  );
}

async function Settings({ c, problems }: { c: Contest; problems: string[] }) {
  const [values, { list, left }, everyone] = await Promise.all([
    contestValues(c, problems),
    choices(c.id),
    people(),
  ]);
  const at = phase(c);
  return (
    <ContestForm
      // A save by somebody else shows here once the stage changes.
      key={at}
      stage={at === "upcoming" || at === "running" ? at : "over"}
      values={values}
      choices={list}
      left={left}
      people={everyone}
    />
  );
}

async function Participants({ c }: { c: Contest }) {
  const list = await participants(c.id);
  if (list.length === 0) return null;
  return (
    <Section
      title={c.kind === "team" ? "Teams" : "Participants"}
      meta="Out of competition: scored and shown with a *, without a place. Disqualified: hidden, and can’t submit"
    >
      <table className="table fold num">
        <thead>
          <tr>
            <th scope="col">{c.kind === "team" ? "Team" : "Who"}</th>
            <th scope="col">State</th>
            <th scope="col" className="num">
              Submissions
            </th>
            <th scope="col" style={{ width: "19rem" }}>
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((x) => (
            <tr key={x.id}>
              <td data-m="main">
                {x.name}
                {x.real_name && <span className="sub">{x.real_name}</span>}
                {x.members && (
                  <span className="sub">{x.members.join(", ")}</span>
                )}
              </td>
              <td data-m={x.reason || !x.official ? "wide" : undefined}>
                {x.reason ? (
                  <>
                    <Status tone="bad">Disqualified</Status>
                    <span className="sub">{x.reason}</span>
                  </>
                ) : x.official ? (
                  <Status>In the ranking</Status>
                ) : (
                  <Status tone="warn">Out of competition</Status>
                )}
              </td>
              <td className="num" data-m="value">
                {x.sent}
                <span className="fold-only"> sent</span>
              </td>
              <td className="num" data-m="wide">
                {x.reason ? (
                  <ActionButton
                    action={reinstate.bind(null, c.id, x.id)}
                    label="Put back"
                    busy="Saving…"
                    className="button plain small"
                  />
                ) : (
                  <span className="row" style={{ justifyContent: "flex-end" }}>
                    {!x.setter && (
                      <ActionButton
                        action={setOfficial.bind(null, c.id, x.id, !x.official)}
                        label={
                          x.official ? "Out of competition" : "Count officially"
                        }
                        busy="Saving…"
                        className="button plain small"
                      />
                    )}
                    <Disqualify contest={c.id} id={x.id} name={x.name} />
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
