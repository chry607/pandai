import Link from "next/link";
import { Command } from "@/components/motion";
import { colabCell } from "@/lib/site";

/** The same commands in a Google Colab notebook, for whoever has no fast computer. */
export function Colab({ id, gpu }: { id: string; gpu: boolean }) {
  return (
    <details className="cover" style={{ marginTop: 14 }}>
      <summary>No fast computer? Use Google Colab</summary>
      <p style={{ margin: "0 0 10px" }}>
        <strong>In a Google Colab notebook</strong>
      </p>
      <ol className="stack steps" style={{ gap: 12 }}>
        <li>
          <p>
            Open a{" "}
            <a
              href="https://colab.research.google.com/#create=true"
              target="_blank"
              rel="noreferrer"
              className="link"
            >
              new notebook
            </a>
            . It is free with a Google account.
          </p>
        </li>
        {gpu && (
          <li>
            <p>
              This problem needs a GPU: choose Runtime, Change runtime type, T4
              GPU. It is the same one the judge has.
            </p>
          </li>
        )}
        <li>
          <p>Paste this into the first cell and run it.</p>
          <Command cell>{colabCell(id)}</Command>
        </li>
        <li>
          <p>
            It asks for your{" "}
            <Link href="/tokens" className="link">
              token
            </Link>
            , shows the problem and adds a cell for your solution. Run that
            cell, then these two, each in a cell of its own.
          </p>
          <div className="stack" style={{ gap: 8 }}>
            <Command>!pandai test</Command>
            <Command>!pandai submit</Command>
          </div>
        </li>
      </ol>
      <p className="muted small" style={{ marginTop: 12 }}>
        A notebook with fewer processor cores than the judge gets more time in
        practice, so a slower computer is no disadvantage. In a contest every
        solution runs on the judge.
      </p>
    </details>
  );
}
