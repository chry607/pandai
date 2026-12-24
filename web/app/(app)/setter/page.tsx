import type { Metadata } from "next";
import Link from "next/link";
import { Head, Page, Section, Waiting } from "@/components/page";
import { JobWord, ProblemWord } from "@/components/setter";
import {
  fmtAgo,
  fmtBytes,
  fmtScore,
  fmtSeconds,
  fmtStamp,
  plural,
} from "@/lib/format";
import { requireSetter } from "@/lib/setter";
import { Pick } from "./pick";
import { isFresh, type Job, jobs, type Problem, problems } from "./data";

export const metadata: Metadata = { title: "Problem bank" };

export default function BankPage() {
  return (
    <Page>
      <Head
        title="Problem bank"
        actions={
          <Link
            href="/setter/upload"
            className="button primary"
            transitionTypes={["forward"]}
          >
            Publish a problem
          </Link>
        }
      >
        A problem stays hidden from students until a contest uses it or you open
        it for practice. Once they have practised on it, no contest can use it.
      </Head>
      <Waiting>
        <Bank />
      </Waiting>
    </Page>
  );
}

async function Bank() {
  const me = await requireSetter();
  const [all, uploads] = await Promise.all([problems(), jobs(me, 10)]);
  const list = all.filter((p) => p.version);
  const deleted = all.filter((p) => !p.version);
  const fresh = list.filter((p) => isFresh(p) && !p.contest).length;
  return (
    <>
      <Section
        title={plural(list.length, "problem")}
        meta={`${fresh} still free for a contest`}
      >
        {list.length === 0 ? (
          <p className="empty">
            <strong>Nothing is published yet.</strong>
            Make one from a table with <code>pandai create task</code>, or see{" "}
            <Link href="/syllabus/coach" className="link">
              how to set problems
            </Link>
            .
          </p>
        ) : (
          <Pick
            all={list.map((p) => p.id)}
            fresh={list
              .filter((p) => isFresh(p) && !p.contest)
              .map((p) => p.id)}
            closed={list
              .filter((p) => !p.open_at && !p.contest)
              .map((p) => p.id)}
            free={list.filter((p) => !p.contest).map((p) => p.id)}
          >
            <Problems list={list} />
          </Pick>
        )}
      </Section>
      {deleted.length > 0 && (
        <Section title="Deleted">
          <ul className="stack" style={{ gap: 8 }}>
            {deleted.map((p) => (
              <li key={p.id}>
                <Link href={`/setter/problems/${p.id}`} className="link">
                  {p.title}
                </Link>{" "}
                <span className="muted small">{p.id}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {uploads.length > 0 && (
        <Section title={me.isAdmin ? "Latest uploads" : "Your latest uploads"}>
          <Uploads list={uploads} who={me.isAdmin} />
        </Section>
      )}
    </>
  );
}

function Problems({ list }: { list: Problem[] }) {
  return (
    <div className="table-box">
      <table className="table fold num">
        <thead>
          <tr>
            <th scope="col">Problem</th>
            <th scope="col">State</th>
            <th scope="col" className="wide-only">
              Metric
            </th>
            <th scope="col" className="num">
              Baseline
            </th>
            <th scope="col" className="num">
              Reference
            </th>
            <th scope="col" className="num wide-only">
              Reference time
            </th>
            <th scope="col" className="num">
              Published
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id}>
              <td className="main-cell" data-m="main">
                <div className="pick-cell">
                  <label className="above">
                    <input
                      type="checkbox"
                      name="pick"
                      value={p.id}
                      aria-label={`Select ${p.title}`}
                    />
                  </label>
                  <div>
                    <Link
                      href={`/setter/problems/${p.id}`}
                      className="row-link"
                      transitionTypes={["forward"]}
                    >
                      {p.title}
                    </Link>
                    <small>{p.id}</small>
                  </div>
                </div>
              </td>
              <td data-m="value">
                <ProblemWord p={p} />
              </td>
              <td className="wide-only">
                {p.spec ? (
                  <>
                    {p.spec.metric}
                    <span className="sub">
                      {p.spec.direction} is better, {p.spec.gpu ? "GPU" : "CPU"}
                    </span>
                  </>
                ) : (
                  <span className="dash">–</span>
                )}
              </td>
              <td className="num">{fmtScore(p.min_by_split?.test)}</td>
              <td className="num">{fmtScore(p.sc_by_split?.test)}</td>
              <td className="num wide-only">
                {fmtSeconds(p.reference_wall_s)}
                {p.spec && (
                  <span className="sub">
                    of {fmtSeconds(p.spec.time_limit_s)}
                  </span>
                )}
              </td>
              <td className="num">
                {fmtAgo(p.published_at) ?? "–"}
                <span className="sub">{p.published_by}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Uploads({ list, who }: { list: Job[]; who: boolean }) {
  return (
    <table className="table fold num">
      <thead>
        <tr>
          <th scope="col">Uploaded</th>
          <th scope="col">Problem</th>
          {who && <th scope="col">By</th>}
          <th scope="col">Result</th>
          <th scope="col" className="num">
            Size
          </th>
        </tr>
      </thead>
      <tbody>
        {list.map((j) => (
          <tr key={j.id}>
            <td data-m="main">
              <Link
                href={`/setter/jobs/${j.id}`}
                className="row-link"
                transitionTypes={["forward"]}
              >
                {fmtStamp(j.created_at)}
              </Link>
            </td>
            <td data-m="value">{j.task ?? <span className="dash">–</span>}</td>
            {who && <td>{j.by}</td>}
            <td data-m="main">
              <JobWord status={j.status} />
            </td>
            <td className="num" data-m="value">
              {fmtBytes(Number(j.size_bytes))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
