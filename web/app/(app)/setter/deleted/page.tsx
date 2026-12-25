import type { Metadata } from "next";
import Link from "next/link";
import { ActionButton } from "@/components/action-button";
import { Head, Page, Section, Waiting } from "@/components/page";
import { fmtStamp, plural } from "@/lib/format";
import { requireSetter } from "@/lib/setter";
import { restoreProblem } from "../actions";
import { problems } from "../data";

export const metadata: Metadata = { title: "Deleted problems" };

export default function DeletedPage() {
  return (
    <Page>
      <Head
        title="Deleted problems"
        back={{ href: "/setter", label: "Problem bank" }}
      >
        You can restore a problem for 30 days after it was deleted. Then it is
        gone for good. Results students already have are kept.
      </Head>
      <Waiting>
        <Deleted />
      </Waiting>
    </Page>
  );
}

async function Deleted() {
  await requireSetter();
  const list = (await problems()).filter((p) => !p.version);
  if (list.length === 0)
    return <p className="empty">There are no deleted problems.</p>;
  return (
    <Section title={plural(list.length, "problem")}>
      <table className="table fold num">
        <thead>
          <tr>
            <th scope="col">Problem</th>
            <th scope="col">Deleted</th>
            <th scope="col">Gone for good</th>
            <th scope="col">
              <span className="sr-only">Restore</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id}>
              <td className="main-cell" data-m="main">
                <Link href={`/setter/problems/${p.id}`} className="row-link">
                  {p.title}
                </Link>
                <small>{p.id}</small>
              </td>
              <td>{p.deleted_at && fmtStamp(p.deleted_at)}</td>
              <td data-m="main">in {plural(p.days_left ?? 0, "day")}</td>
              <td className="num" data-m="end">
                <div className="above">
                  <ActionButton
                    action={restoreProblem.bind(null, p.id)}
                    label="Restore"
                    busy="Restoring…"
                  />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}
