"use client";
import { useActionState } from "react";
import { Label } from "@/components/motion";
import { setOwnPassword } from "./actions";

export function SetPasswordForm({ username }: { username: string }) {
  const [state, action, pending] = useActionState(setOwnPassword, null);
  const error = state?.error;
  return (
    <form
      action={action}
      className="welcome-form"
      aria-describedby={error ? "set-error" : undefined}
    >
      {/* Lets password managers save the new password under the right account. */}
      <input
        type="text"
        name="username"
        value={username}
        autoComplete="username"
        readOnly
        hidden
      />
      <div className="field">
        <label htmlFor="current">Password you were given</label>
        <input
          id="current"
          className="input"
          name="current"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <div className="field">
        <label htmlFor="new">New password</label>
        <input
          id="new"
          className="input"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          aria-describedby="new-note"
          required
        />
        <p id="new-note" className="field-note">
          At least 8 characters.
        </p>
      </div>
      <div className="field">
        <label htmlFor="again">New password again</label>
        <input
          id="again"
          className="input"
          name="again"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </div>
      {error && !pending && (
        <p id="set-error" role="alert" className="error-text">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="button primary">
        <Label
          text={pending ? "Saving…" : "Save password"}
          options={["Saving…", "Save password"]}
        />
      </button>
    </form>
  );
}
