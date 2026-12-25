import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Command } from "@/components/motion";
import { Bones, Head, Page, Section, Waiting } from "@/components/page";
import { requireSetter } from "@/lib/setter";
import { problem } from "../data";
import { UploadForm } from "./form";

export const metadata: Metadata = { title: "Publish" };

const TREE = `my-problem/
  task.yaml
  statement.md
  starter/solution.py
  baseline.py
  reference.py
  grader.py
  data/public/
  data/private/
    prevalidation/
    validation/
    test/
      inputs/
      labels/`;

type Props = PageProps<"/setter/upload">;

export default function UploadPage(props: Props) {
  return (
    <Page>
      <Waiting fallback={<Bones head />}>
        <Upload {...props} />
      </Waiting>
    </Page>
  );
}

/** With ?problem=<id>, only a new version of that problem is taken. */
async function Upload({ searchParams }: Props) {
  await requireSetter();
  const { problem: id } = await searchParams;
  const old = typeof id === "string" ? await problem(id) : null;
  if (id && !old?.version) notFound();
  const folder = old?.id ?? "my-problem";
  return (
    <>
      <Head
        title={old ? `Update ${old.title}` : "Publish a problem"}
        back={
          old
            ? { href: `/setter/problems/${old.id}`, label: old.title }
            : undefined
        }
      >
        The judge stores the hidden data, runs the baseline and the reference,
        and publishes the problem only if both are fine. How to make one is in{" "}
        <Link href="/syllabus/coach" className="link">
          Setting problems and contests
        </Link>
        .
      </Head>
      <div className="split even">
        <div className="stack">
          <Section title="The folder, as a zip" panel>
            <UploadForm update={old?.id ?? null} />
          </Section>
          <Section title="Or from the terminal">
            <div className="stack" style={{ gap: 10 }}>
              <Command>{`pandai task test ${folder}`}</Command>
              <Command>{`pandai task publish ${folder}`}</Command>
            </div>
          </Section>
        </div>
        <Section title="Before you publish">
          <div className="stack" style={{ gap: 18 }}>
            <ol className="stack steps" style={{ gap: 10 }}>
              <li>
                Is your problem a table? <code>pandai create task</code> makes
                the whole folder from it, without code.
              </li>
              <li>
                Run <code>pandai task test</code> until it says the folder is
                ready. Publishing makes the same checks on the real judge.
              </li>
              <li>
                Let somebody solve it with only what students get:{" "}
                <code>pandai task kit</code> makes that zip.
              </li>
              <li>
                Zip the folder itself. Leave out notebooks and the script that
                made the data.
              </li>
              <li>
                The statement, the starter, grader.py and data/public reach
                students when the problem opens. The labels never do.
              </li>
              <li>
                Any change makes a new version. Don’t change hidden data once
                students have submitted.
              </li>
            </ol>
            <pre className="trace">{TREE}</pre>
          </div>
        </Section>
      </div>
    </>
  );
}
