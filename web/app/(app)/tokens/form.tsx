"use client";
import { CopyButton, Label } from "@/components/motion";
import { useForm } from "@/components/use-form";
import { createToken } from "./actions";

export function NewTokenForm() {
  const { result, pending, onSubmit } = useForm(createToken, { clear: true });
  return (
    <div className="stack" style={{ gap: 12 }}>
      <form onSubmit={onSubmit} className="inline-form">
        <div className="field">
          <label htmlFor="token-name">Name of this computer</label>
          <input
            id="token-name"
            name="name"
            className="input"
            required
            maxLength={60}
            autoComplete="off"
          />
        </div>
        <button type="submit" className="button primary" disabled={pending}>
          <Label
            text={pending ? "Making…" : "Make a token"}
            options={["Making…", "Make a token"]}
          />
        </button>
      </form>
      <div aria-live="polite">
        {result?.ok === false && <p className="error-text">{result.error}</p>}
        {result?.ok && (
          <div className="stack arrive" style={{ gap: 8 }}>
            <div className="command">
              <code>{result.token}</code>
              <CopyButton text={result.token} label="Copy the token" />
            </div>
            <p className="muted small">
              The token for {result.name}. Copy it now: it is not shown again.
              Keep it to yourself, because it acts as you.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
