import type { Metadata } from "next";
import Link from "next/link";
import { Command } from "@/components/motion";
import { Head, Page, Section, Waiting } from "@/components/page";
import { requireSetter } from "@/lib/setter";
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

export default function UploadPage() {
  return (
    <Page>
      <Head title="Publish a problem">
        The judge stores the hidden data, runs the baseline and the reference,
        and publishes the problem only if both are fine. How to make one is in{" "}
        <Link href="/syllabus/coach" className="link">
          Setting problems and contests
        </Link>
        .
      </Head>
      <Waiting>
        <Upload />
      </Waiting>
    </Page>
  );
}

async function Upload() {
  await requireSetter();
  return (
    <div className="split even">
      <div className="stack">
        <Section title="The folder, as a zip" panel>
          <UploadForm />
        </Section>
        <Section title="Or from the terminal">
          <div className="stack" style={{ gap: 10 }}>
            <Command>pandai task test my-problem</Command>
            <Command>pandai task publish my-problem</Command>
          </div>
        </Section>
      </div>
      <Section title="Before you publish">
        <div className="stack" style={{ gap: 18 }}>
          <ol className="stack steps" style={{ gap: 10 }}>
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
  );
}
