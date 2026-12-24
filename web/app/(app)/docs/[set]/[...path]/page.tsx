import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Head, Page, Waiting } from "@/components/page";
import { ToHash } from "@/components/to-hash";
import { packages, refPage } from "@/lib/reference";
import { Reference } from "./reference";

type Props = PageProps<"/docs/[set]/[...path]">;

const read = cache((id: string, path: string) => refPage(id, path));
const find = async (params: Props["params"]) => {
  const { set, path } = await params;
  const p = read(set, path.map(decodeURIComponent).join("/"));
  return p && { ...p, set: packages().find((s) => s.id === set)! };
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await find(params))?.title ?? "Package docs" };
}

export default function RefPage({ params }: Props) {
  return (
    <Page>
      <Waiting>
        <Content params={params} />
      </Waiting>
    </Page>
  );
}

/** Below this many, one sees them all while scrolling. */
const MANY = 4;

async function Content({ params }: Pick<Props, "params">) {
  const p = await find(params);
  if (!p) notFound();
  return (
    <>
      <Head
        title={p.title}
        back={{
          href: `/docs/${p.set.id}?in=${encodeURIComponent(p.parent)}`,
          label: `${p.set.title}: ${p.parent}`,
        }}
      />
      {p.names.length >= MANY && (
        <details className="ref-names">
          <summary>
            On this page: {p.names.length}{" "}
            {p.kind === "class" ? "methods and properties" : "names"}
          </summary>
          <ul>
            {p.names.map((n) => (
              <li key={n}>
                <a href={`#${n}`}>
                  {p.kind === "class" ? n.split(".").pop() : n}
                </a>
              </li>
            ))}
          </ul>
        </details>
      )}
      <Reference html={p.html} />
      <ToHash />
      <p className="muted small">
        From the documentation of {p.set.title} {p.set.version} (
        {p.set.license || "see its license"}).{" "}
        <a href={p.source} className="link" rel="noreferrer">
          Official page
        </a>
      </p>
    </>
  );
}
