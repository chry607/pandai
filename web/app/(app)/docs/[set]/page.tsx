import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Facts, Head, Page, Section, Waiting } from "@/components/page";
import {
  chapters,
  entries,
  type Entry,
  type Package,
  packages,
  terms,
} from "@/lib/reference";

type Props = PageProps<"/docs/[set]">;

export const generateStaticParams = () =>
  packages().map((s) => ({ set: s.id }));

const find = async (params: Props["params"]) => {
  const { set } = await params;
  return packages().find((s) => s.id === set);
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.title ?? "Package docs" };
}

/** One package: its chapters, or what is in the one that ?in= names. */
export default function PackagePage({ params, searchParams }: Props) {
  return (
    <Page>
      <Waiting>
        <Contents params={params} searchParams={searchParams} />
      </Waiting>
    </Page>
  );
}

/** Up to this many pages are listed right away. */
const SHORT = 120;

async function Contents({ params, searchParams }: Props) {
  const s: Package | undefined = await find(params);
  if (!s) notFound();
  const { in: name } = await searchParams;
  const all = chapters(s.id);
  const one = all.find((c) => c.name === name);
  if (one)
    return (
      <>
        <Head
          title={one.name}
          back={{ href: `/docs/${s.id}`, label: `${s.title} ${s.version}` }}
        />
        <Entries id={s.id} rows={entries(s.id, one.name)} />
      </>
    );
  const license = terms(s.id); // catboost comes without a copy of its own
  const short = all.reduce((n, c) => n + c.pages, 0) <= SHORT;
  return (
    <>
      <Head
        title={`${s.title} ${s.version}`}
        back={{ href: "/docs", label: "Package docs" }}
      >
        {s.line}
      </Head>
      {short ? (
        all.map((c) => (
          <Section key={c.name} title={c.name}>
            <Entries id={s.id} rows={entries(s.id, c.name)} />
          </Section>
        ))
      ) : (
        <ul className="ref-chapters">
          {all.map((c) => (
            <li key={c.name}>
              <Link href={`/docs/${s.id}?in=${encodeURIComponent(c.name)}`}>
                {c.name}
              </Link>
              <span className="muted small num">{c.pages}</span>
            </li>
          ))}
        </ul>
      )}
      <Section title="About these pages">
        <Facts
          items={[
            [
              "Official site",
              <a key="s" href={s.site} className="link" rel="noreferrer">
                {new URL(s.site).host}
              </a>,
            ],
            ["License", s.license],
          ]}
        />
        {license && (
          <details className="ref-terms">
            <summary>License text</summary>
            <pre>{license}</pre>
          </details>
        )}
      </Section>
    </>
  );
}

function Entries({ id, rows }: { id: string; rows: Entry[] }) {
  return (
    <dl className="ref-list">
      {rows.map((e) => (
        <div key={e.path}>
          <dt>
            <Link
              href={`/docs/${id}/${e.path}`}
              transitionTypes={["forward"]}
              prefetch={false}
            >
              {e.kind === "guide" ? e.title : <code>{e.title}</code>}
            </Link>
          </dt>
          <dd>{e.line}</dd>
        </div>
      ))}
    </dl>
  );
}
