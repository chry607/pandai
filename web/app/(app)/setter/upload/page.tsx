import type { Metadata } from "next";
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
        and publishes the problem only if both are fine. How to make one is in
        the{" "}
        <a
          href="https://github.com/chry607/pandai/blob/main/docs/coach.md"
          target="_blank"
          rel="noreferrer"
          className="link"
        >
          setter guide
        </a>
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
            <Command>icaic task test my-problem</Command>
            <Command>icaic task publish my-problem</Command>
          </div>
        </Section>
      </div>
      <Section title="Before you publish">
        <div className="stack" style={{ gap: 18 }}>
          <ol className="stack steps" style={{ gap: 10 }}>
            <li>
              Run <code>icaic task test</code> until it says the folder is
              ready. Publishing makes the same checks on the real judge.
            </li>
            <li>
              Let somebody solve it with only what students get:{" "}
              <code>icaic task kit</code> makes that zip.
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
