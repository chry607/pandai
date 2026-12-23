"use client";
import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  startTransition,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { finishSubmission, startSubmission } from "@/app/(app)/actions";
import { fmtBytes } from "@/lib/format";
import { put } from "@/lib/put";
import { Label } from "./motion";

type Phase =
  | { at: "idle" }
  | { at: "busy"; label: string; sent: number }
  | { at: "error"; message: string };

async function sha256(file: File) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    await file.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

/** A place to drop one file, or choose it. Shared by submitting and publishing. */
export function FileDrop({
  accept,
  prompt,
  note,
  file,
  onFile,
  disabled,
}: {
  accept: string;
  prompt: string;
  note: string;
  file: File | null;
  onFile: (file: File | null) => void;
  disabled: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // A file may have been chosen before the page's scripts had loaded.
  const early = useEffectEvent(() => {
    const chosen = input.current?.files?.[0];
    if (chosen && !file) onFile(chosen);
  });
  useEffect(() => early(), []);
  return (
    <div
      className="drop"
      data-over={over || undefined}
      data-filled={file ? true : undefined}
      onDragEnter={() => setOver(true)}
      onDragLeave={() => setOver(false)}
      onDrop={() => setOver(false)}
    >
      <input
        ref={input}
        type="file"
        accept={accept}
        aria-label={prompt}
        disabled={disabled}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
      />
      <strong key={file?.name ?? ""} className="arrive">
        {file ? file.name : prompt}
      </strong>
      <span className="num">{file ? fmtBytes(file.size) : note}</span>
      {file && !disabled && (
        <button
          type="button"
          className="copy"
          aria-label={`Remove ${file.name}`}
          title="Remove"
          onClick={() => {
            if (input.current) input.current.value = "";
            onFile(null);
          }}
        >
          <X aria-hidden />
        </button>
      )}
    </div>
  );
}

/** One file, graded as the problem's entry (solution.py or solution.ipynb). */
export function SubmitForm({
  taskId,
  contestId = null,
  entry,
  sizeLimitMb,
  left = null,
}: {
  taskId: string;
  contestId?: string | null;
  entry: string;
  sizeLimitMb: number;
  /** Submissions left, when there is a cap. */
  left?: number | null;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [round, setRound] = useState(0);
  const ext = entry.slice(entry.lastIndexOf("."));
  const busy = phase.at === "busy";

  async function submit() {
    if (!file) return;
    const fail = (message: string) => setPhase({ at: "error", message });
    if (!file.name.toLowerCase().endsWith(ext))
      return fail(`This problem takes one ${ext} file.`);
    if (file.size > sizeLimitMb * 2 ** 20)
      return fail(`The file is larger than ${sizeLimitMb} MB.`);
    try {
      setPhase({ at: "busy", label: "Checking…", sent: 0 });
      const s = await startSubmission({
        taskId,
        contestId,
        filename: file.name,
        size: file.size,
        sha256: await sha256(file),
      });
      if (!s.ok) return fail(s.error);
      setPhase({ at: "busy", label: "Uploading…", sent: 0 });
      await put(s.url, file, s.headers, (sent) =>
        setPhase({ at: "busy", label: "Uploading…", sent: sent / file.size }),
      );
      setPhase({ at: "busy", label: "Sending…", sent: 1 });
      const f = await finishSubmission(s.id);
      if (!f.ok) return fail(f.error);
      startTransition(() => {
        router.push(`/submissions/${s.id}`, { transitionTypes: ["forward"] });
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
        void submit();
      }}
    >
      <FileDrop
        key={round}
        accept={ext}
        prompt={`Choose your ${entry}`}
        note={`or drop it here, up to ${sizeLimitMb} MB`}
        file={file}
        onFile={(f) => {
          setFile(f);
          setPhase({ at: "idle" });
        }}
        disabled={busy}
      />
      {busy && (
        <div
          className="progress"
          style={{ "--v": phase.sent } as React.CSSProperties}
        >
          <i />
        </div>
      )}
      <div aria-live="polite">
        {phase.at === "error" && (
          <p className="error-text arrive">{phase.message}</p>
        )}
      </div>
      <button
        type="submit"
        className="button primary"
        disabled={!file || busy || left === 0}
      >
        <Label
          text={busy ? phase.label : "Submit"}
          options={["Submit", "Checking…", "Uploading…", "Sending…"]}
        />
      </button>
      {left !== null && (
        <p className="muted small num">
          {left === 0
            ? "You have used every submission for this problem."
            : `${left} left for this problem. A repeat of the same file doesn’t count.`}
        </p>
      )}
    </form>
  );
}
