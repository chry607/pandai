"use client";
import { useActionState, useState } from "react";
import { Label } from "@/components/motion";
import { signInWithStudentNumber } from "./sign-in-action";

export function SignInForm() {
  const [state, action, pending] = useActionState(
    signInWithStudentNumber,
    null,
  );
  const error = state?.error;
  // Controlled, so a wrong password doesn't clear it (React resets a form after its action).
  const [studentNumber, setStudentNumber] = useState("");

  return (
    <form
      action={action}
      className="welcome-form"
      aria-describedby={error ? "signin-error" : undefined}
    >
      <div className="field">
        <label htmlFor="student-number">Student number</label>
        <input
          id="student-number"
          className="input num"
          name="studentNumber"
          value={studentNumber}
          onChange={(e) => setStudentNumber(e.target.value)}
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
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input
          id="password"
          className="input"
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      {error && !pending && (
        <p id="signin-error" role="alert" className="error-text">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="button primary">
        <Label
          text={pending ? "Signing in…" : "Sign in"}
          options={["Signing in…", "Sign in"]}
        />
      </button>
    </form>
  );
}
