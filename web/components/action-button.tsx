"use client";
import { type ReactNode, useState, useTransition } from "react";
import type { Done } from "@/app/(app)/actions";
import { Label } from "./motion";
import { useOnLeave } from "./use-form";

/** A button for one server action. Says what is happening, and why it did not work. */
export function ActionButton({
  action,
  label,
  busy,
  confirm: question,
  className = "button",
  children,
}: {
  action: () => Promise<Done>;
  label: string;
  busy: string;
  /** Asked first, for what can't be undone. */
  confirm?: string;
  className?: string;
  /** Shown after it worked, in place of the button. */
  children?: ReactNode;
}) {
  const [result, setResult] = useState<Done | null>(null);
  const [pending, start] = useTransition();
  useOnLeave(() => setResult(null));
  if (result?.ok && children) return children;
  return (
    <span className="action">
      <button
        type="button"
        className={className}
        disabled={pending}
        onClick={() => {
          if (question && !confirm(question)) return;
          start(async () => setResult(await action()));
        }}
      >
        <Label text={pending ? busy : label} options={[busy, label]} />
      </button>
      {result?.ok === false && !pending && (
        <span role="alert" className="error-text">
          {result.error}
        </span>
      )}
    </span>
  );
}
