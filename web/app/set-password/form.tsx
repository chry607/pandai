"use client";
import { useActionState } from "react";
import { setOwnPassword } from "./actions";

export function SetPasswordForm({ username }: { username: string }) {
  const [state, action, pending] = useActionState(setOwnPassword, null);
  const error = state?.error;
  return (
    <form
      action={action}
      className="signin"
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
      <label className="field">
        <span>Password you were given</span>
        <input
          name="current"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <label className="field">
        <span>New password</span>
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          aria-describedby="set-hint"
          required
        />
      </label>
      <label className="field">
        <span>New password again</span>
        <input
          name="again"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </label>
      <p id="set-hint" className="set-hint">
        At least 8 characters. Only you will know it.
      </p>
      {error && (
        <p id="set-error" role="alert" className="signin-error">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="signin-button">
        {pending ? "Saving…" : "Save password"}
      </button>
    </form>
  );
}
