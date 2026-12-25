import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bones, Facts, Head, Page, Section, Waiting } from "@/components/page";
import { WaitFor } from "@/components/refresh";
import { JobWord, Scale } from "@/components/setter";
import { fmtBytes, fmtSeconds, fmtStamp } from "@/lib/format";
import { requireSetter } from "@/lib/setter";
import { checkJob } from "../../actions";
import { job } from "../../data";

type Props = PageProps<"/setter/jobs/[id]">;

export const metadata: Metadata = { title: "Upload" };

export default function JobPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <JobView {...props} />
      </Waiting>
    </Page>
  );
}

async function JobView({ params }: Props) {
  const me = await requireSetter();
  const j = await job(me, (await params).id);
  if (!j) notFound();
  const r = j.result ?? {};
  const again = (
    <Link href="/setter/upload" className="button">
      Upload again
    </Link>
  );
  return (
    <>
      <Head
        title={j.task ?? r.task ?? "A new upload"}
        back={{ href: "/setter", label: "Problem bank" }}
        actions={
          j.status === "published" && r.task ? (
            <Link
              href={`/setter/problems/${r.task}`}
              className="button primary"
              transitionTypes={["forward"]}
            >
              Go to the problem
            </Link>
          ) : (
            j.status !== "running" && again
          )
        }
      >
        Uploaded {fmtStamp(j.created_at)}
        {j.by && me.isAdmin && ` by ${j.by}`}, {fmtBytes(Number(j.size_bytes))}.
      </Head>
      <p className="verdict-word" role="status">
        <JobWord status={j.status} />
      </p>

      {j.status === "running" && (
        <>
          <WaitFor id={j.id} status={j.status} ask={checkJob} />
          <p className="lede">
            The judge is storing the hidden data, then runs the baseline and the
            reference on every split. That takes their running time plus a few
            minutes. You can leave this page; the result is kept.
          </p>
        </>
      )}
      {j.status === "uploading" && (
        <p className="lede">
          The upload never finished, so nothing was published.
        </p>
      )}
      {j.status === "failed" && (
        <Section title="Not your problem’s fault">
          <div className="stack" style={{ gap: 14 }}>
            <p className="lede">
              Upload it again. If that fails too, tell an admin the number of
              this upload: {j.id}
            </p>
            {j.error && <pre className="trace">{j.error}</pre>}
          </div>
        </Section>
      )}
      {j.status === "rejected" && (
        <>
          <Section title="Why it was not published">
            <ul className="stack bullets" style={{ gap: 8 }}>
              {(r.problems ?? ["The judge gave no reason."]).map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </Section>
          {r.min && r.sc && (
            <Section title="What the judge measured">
              <Scale min={r.min} sc={r.sc} />
            </Section>
          )}
          {Object.entries(r.runs ?? {})
            .filter(([, run]) => run.traceback)
            .map(([who, run]) => (
              <Section key={who} title={`Error in the ${who}`}>
                <pre className="trace">{run.traceback}</pre>
              </Section>
            ))}
        </>
      )}
      {j.status === "published" && r.min_by_split && r.sc_by_split && (
        <div className="split">
          <Section title="Scores on the judge">
            <Scale min={r.min_by_split} sc={r.sc_by_split} />
          </Section>
          <Section title="This version">
            <Facts
              items={[
                ["Version", r.version],
                ["Finished", j.finished_at && fmtStamp(j.finished_at)],
                ["The reference took", fmtSeconds(r.reference_wall_s)],
              ]}
            />
          </Section>
        </div>
      )}
    </>
  );
}
