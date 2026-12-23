"use client";
import { useRouter } from "next/navigation";
import { startTransition, useState } from "react";
import { Label } from "@/components/motion";
import { FileDrop } from "@/components/submit-form";
import { fmtBytes } from "@/lib/format";
import { put } from "@/lib/put";
import { createUpload, startPublish } from "../actions";

type Phase =
  | { at: "idle" }
  | { at: "busy"; label: string; sent: number }
  | { at: "error"; message: string };

export function UploadForm() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [round, setRound] = useState(0);
  const busy = phase.at === "busy";

  async function publish() {
    if (!file) return;
    const fail = (message: string) => setPhase({ at: "error", message });
    if (!file.name.toLowerCase().endsWith(".zip"))
      return fail("Choose a .zip file.");
    try {
      setPhase({ at: "busy", label: "Preparing…", sent: 0 });
      const up = await createUpload(file.size);
      if (!up.ok) return fail(up.error);
      await put(up.url, file, up.headers, (sent) =>
        setPhase({ at: "busy", label: "Uploading…", sent }),
      );
      setPhase({ at: "busy", label: "Starting…", sent: file.size });
      const started = await startPublish(up.jobId);
      if (!started.ok) return fail(started.error);
      startTransition(() => {
        router.push(`/setter/jobs/${up.jobId}`, {
          transitionTypes: ["forward"],
        });
        // An empty form for whoever comes back to this page.
        setRound(round + 1);
        setFile(null);
        setPhase({ at: "idle" });
      });
    } catch (e) {
      fail((e as Error).message);
    }
  }

  return (
    <form
      className="stack"
      style={{ gap: 12 }}
      onSubmit={(e) => {
        e.preventDefault();
        void publish();
      }}
    >
      <FileDrop
        key={round}
        accept=".zip"
        prompt="Choose the folder’s zip"
        note="or drop it here, up to 5 GB"
        file={file}
        onFile={(f) => {
          setFile(f);
          setPhase({ at: "idle" });
        }}
        disabled={busy}
      />
      {busy && file && (
        <>
          <div
            className="progress"
            style={{ "--v": phase.sent / file.size } as React.CSSProperties}
          >
            <i />
          </div>
          <p className="muted small num">
            {fmtBytes(phase.sent)} of {fmtBytes(file.size)}. Keep this page open
            until the upload is done.
          </p>
        </>
      )}
      <div aria-live="polite">
        {phase.at === "error" && (
          <p className="error-text arrive">{phase.message}</p>
        )}
      </div>
      <button type="submit" className="button primary" disabled={!file || busy}>
        <Label
          text={busy ? phase.label : "Upload and publish"}
          options={[
            "Upload and publish",
            "Preparing…",
            "Uploading…",
            "Starting…",
          ]}
        />
      </button>
    </form>
  );
}
