import type { Metadata } from "next";
import Link from "next/link";
import { Head, Page, Section, Waiting } from "@/components/page";
import { PhaseWord, shape } from "@/components/phase";
import { fmtStamp, plural } from "@/lib/format";
import { contests } from "@/lib/play";
import { requireSetter } from "@/lib/setter";

export const metadata: Metadata = { title: "Set contests" };

export default function SetContestsPage() {
  return (
    <Page>
      <Head
        title="Set contests"
        actions={
          <Link
            href="/setter/contests/new"
            className="button primary"
            transitionTypes={["forward"]}
          >
            New contest
          </Link>
        }
      >
        Plan mock contests from problems nobody has practised on, and look after
        them while they run.
      </Head>
      <Waiting>
        <List />
      </Waiting>
    </Page>
  );
}

async function List() {
  await requireSetter();
  const list = await contests();
  if (list.length === 0)
    return (
      <p className="empty">
        <strong>No contests yet.</strong>
        Make the first one with problems from the bank.
      </p>
    );
  return (
    <Section title={plural(list.length, "contest")} meta="Newest first">
      <table className="table fold num">
        <thead>
          <tr>
            <th scope="col">Contest</th>
            <th scope="col">State</th>
            <th scope="col" className="num">
              Starts
            </th>
            <th scope="col" className="num">
              Took part
            </th>
            <th scope="col" className="num">
              Set by
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((c) => (
            <tr key={c.id}>
              <td className="main-cell" data-m="main">
                <Link
                  href={`/setter/contests/${c.id}`}
                  className="row-link"
                  transitionTypes={["forward"]}
                >
                  {c.title}
                </Link>
                <small>{shape(c)}</small>
              </td>
              <td data-m="value">
                <PhaseWord c={c} />
              </td>
              <td className="num" data-m="main">
                {fmtStamp(c.start_at)}
              </td>
              <td className="num">
                {c.kind === "team"
                  ? plural(c.participants, "team")
                  : plural(c.participants, "person", "people")}
              </td>
              <td className="num">{c.created_by ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
