"use client";
import { useActionState } from "react";
import { signInWithStudentNumber } from "./sign-in-action";

export function SignInForm() {
  const [state, action, pending] = useActionState(
    signInWithStudentNumber,
    null,
  );
  const error = state?.error;

  return (
    <form
      action={action}
      className="signin"
      aria-describedby={error ? "signin-error" : undefined}
    >
      <label className="field">
        <span>Student number</span>
        <input
          name="studentNumber"
          type="text"
          inputMode="numeric"
          pattern="[0-9]{9}"
          maxLength={9}
          title="9 digits, no dash, e.g. 202401096"
          autoComplete="username"
          autoCapitalize="off"
          spellCheck={false}
          required
        />
      </label>
      <label className="field">
        <span>Password</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error && (
        <p id="signin-error" role="alert" className="signin-error">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="signin-button">
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
