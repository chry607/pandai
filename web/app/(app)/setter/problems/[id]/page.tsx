import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/action-button";
import { Command } from "@/components/motion";
import { Bones, Facts, Head, Page, Section, Waiting } from "@/components/page";
import { ProblemWord, Scale } from "@/components/setter";
import { Status } from "@/components/status";
import { SubmissionsTable } from "@/components/submissions";
import { SubmitForm } from "@/components/submit-form";
import { fmtAgo, fmtScore, fmtSeconds, fmtStamp, plural } from "@/lib/format";
import { submissions } from "@/lib/play";
import { requireSetter } from "@/lib/setter";
import { TagsForm } from "@/app/(app)/problems/[id]/mine";
import { deleteProblem, openForPractice, restoreProblem } from "../../actions";
import {
  downloads,
  isFresh,
  type Problem,
  problem,
  versions,
} from "../../data";

type Props = PageProps<"/setter/problems/[id]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await requireSetter();
  return { title: (await problem((await params).id))?.title ?? "Problem" };
}

export default function SetterProblemPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Manage {...props} />
      </Waiting>
    </Page>
  );
}

/** What the state means, and what can be done about it. */
function explain(p: Problem) {
  if (!p.version)
    return "Students and contests can’t use it. Its results are kept, and restoring it brings it back hidden from students.";
  if (p.contest)
    return "Students can’t practise it until that contest ends. It opens by itself once the contest is final.";
  if (p.open_at)
    return p.practised
      ? "Students can practise it. Some have, so no contest can use it any more."
      : "Students can practise it. None has yet.";
  return "Only problem setters see it. Put it in a contest, or open it for practice.";
}

const TEST: Record<string, string> = {
  hidden: "never shown",
  after_submission: "shown with each result",
  after_date: "shown after a contest",
};

/** How many submissions the page starts with. */
const FEW = 15;

async function Manage({ params, searchParams }: Props) {
  const me = await requireSetter();
  const { id } = await params;
  const [p, history, log, subs] = await Promise.all([
    problem(id),
    versions(id),
    downloads(id),
    submissions(me, { taskId: id, all: true }, 100),
  ]);
  if (!p) notFound();
  const s = p.spec;
  const shown = (await searchParams).all ? subs : subs.slice(0, FEW);
  return (
    <>
      <Head
        title={p.title}
        back={{ href: "/setter", label: "Problem bank" }}
        actions={
          p.version && (
            <>
              <Link href={`/problems/${p.id}`} className="button">
                See it as a student
              </Link>
              {/* A route handler: a plain link, so nothing prefetches the download. */}
              <a href={`/setter/problems/${p.id}/package`} className="button">
                Download the package
              </a>
            </>
          )
        }
      >
        {p.id}
        {p.published_at && `, published ${fmtStamp(p.published_at)}`}
        {p.published_by && ` by ${p.published_by}`}.
      </Head>

      <section className="panel row between" aria-label="State">
        <div className="stack" style={{ gap: 6 }}>
          <p className="verdict-word">
            <ProblemWord p={p} />
          </p>
          <p className="lede">{explain(p)}</p>
        </div>
        {!p.version && (
          <ActionButton
            action={restoreProblem.bind(null, p.id)}
            label="Restore"
            busy="Restoring…"
          />
        )}
        {p.version && !p.open_at && !p.contest && (
          <ActionButton
            action={openForPractice.bind(null, p.id)}
            label="Open for practice"
            busy="Opening…"
            confirm={
              isFresh(p)
                ? `Open “${p.title}” for practice? Students can then download its hidden inputs, and once they do, it can never be used in a contest.`
                : `Open “${p.title}” for practice? Students will see it.`
            }
          />
        )}
      </section>

      <div className="split">
        <div className="stack" style={{ gap: 40 }}>
          {p.version && (
            <Section
              title="Baseline and reference"
              meta="0 points is the baseline; 100 is 90% of the way to the reference"
            >
              <Scale min={p.min_by_split ?? {}} sc={p.sc_by_split ?? {}} />
            </Section>
          )}
          <Section
            title="Submissions"
            meta={
              subs.length > 0 &&
              `${subs.length === 100 ? "The latest 100" : plural(subs.length, "submission")}, from ${plural(new Set(subs.map((x) => x.user_id)).size, "person", "people")}`
            }
          >
            {subs.length === 0 ? (
              <p className="muted small">Nobody has submitted yet.</p>
            ) : (
              <>
                <SubmissionsTable rows={shown} who place />
                {shown.length < subs.length && (
                  <p style={{ marginTop: 14 }}>
                    <Link href="?all=1" scroll={false} className="link small">
                      Show all {subs.length}
                    </Link>
                  </p>
                )}
              </>
            )}
          </Section>
          <Section title="Versions" meta="Any change publishes a new one">
            <table className="table fold num">
              <thead>
                <tr>
                  <th scope="col">Version</th>
                  <th scope="col" className="num">
                    Baseline
                  </th>
                  <th scope="col" className="num">
                    Reference
                  </th>
                  <th scope="col" className="num">
                    Published
                  </th>
                  <th scope="col">
                    <span className="sr-only">Package</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {history.map((v) => (
                  <tr key={v.id}>
                    <td data-m="main">
                      <code>{v.version}</code>
                      {v.current && (
                        <span className="sub">
                          <Status tone="ok">Current</Status>
                        </span>
                      )}
                    </td>
                    <td className="num">{fmtScore(v.min_by_split.test)}</td>
                    <td className="num">{fmtScore(v.sc_by_split.test)}</td>
                    <td className="num" data-m="value">
                      {fmtStamp(v.published_at)}
                      <span className="sub">{v.published_by}</span>
                    </td>
                    <td className="num" data-m="end">
                      <a
                        href={`/setter/problems/${p.id}/package?version=${v.version}`}
                        className="link"
                        aria-label={`Download version ${v.version}`}
                      >
                        Download
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Section>
        </div>
        <aside className="stack">
          {s && (
            <Section title="Try a file on the judge" panel>
              <SubmitForm
                taskId={p.id}
                entry={s.entry}
                sizeLimitMb={s.size_limit_mb}
              />
              <p className="muted small" style={{ marginTop: 10 }}>
                Graded as in a contest, but it counts for nothing.
              </p>
            </Section>
          )}
          {s && (
            <Section title="Limits and scoring">
              <Facts
                items={[
                  ["Metric", `${s.metric}, ${s.direction} is better`],
                  ["Hardware", s.gpu ? "T4 GPU" : "CPU"],
                  ["Time limit", fmtSeconds(s.time_limit_s)],
                  ["The reference took", fmtSeconds(p.reference_wall_s)],
                  ["File", `${s.entry}, up to ${s.size_limit_mb} MB`],
                  ["Test scores", TEST[s.test_visibility]],
                ]}
              />
            </Section>
          )}
          <Section title="What it is about">
            <TagsForm id={p.id} topics={p.topics} difficulty={p.difficulty} />
          </Section>
          {p.version && (
            <Section title="Change it">
              <div className="stack" style={{ gap: 10 }}>
                <Link
                  href={`/setter/upload?problem=${p.id}`}
                  className="button"
                  transitionTypes={["forward"]}
                >
                  Upload a new version
                </Link>
                <p className="muted small">Or from the terminal:</p>
                <Command>{`pandai task pull ${p.id}`}</Command>
                <Command>{`pandai task test ${p.id}`}</Command>
                <Command>{`pandai task publish ${p.id}`}</Command>
                <p className="muted small">
                  Contests keep the version they started with.
                </p>
              </div>
            </Section>
          )}
          <Section
            title="Hidden inputs downloaded"
            meta={log.length > 0 && log.length}
          >
            {log.length === 0 ? (
              <p className="muted small">By nobody yet.</p>
            ) : (
              <ul className="stack num" style={{ gap: 8 }}>
                {log.map((d) => (
                  <li key={`${d.who}:${d.version}`} className="row between">
                    <span>{d.who}</span>
                    <span className="muted small">
                      {plural(d.times, "time")}, {fmtAgo(d.last_at)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          {p.version && (
            <Section title="Delete it">
              <div className="stack" style={{ gap: 10 }}>
                <p className="muted small">
                  {p.contest
                    ? `It is in ${p.contest}. Take it out of that contest, or wait until it is over.`
                    : "Students and contests can’t use it any more. Past contests, submissions and scores stay, and you can restore it."}
                </p>
                {!p.contest && (
                  <ActionButton
                    action={deleteProblem.bind(null, p.id)}
                    label="Delete the problem"
                    busy="Deleting…"
                    className="button danger"
                    confirm={`Delete “${p.title}”? ${p.open_at ? "Students can’t practise it any more. " : ""}You can restore it later.`}
                  />
                )}
              </div>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}
