"use client";
import { useId, useState, useTransition } from "react";
import { ActionButton } from "@/components/action-button";
import { CopyButton, Label, Tick } from "@/components/motion";
import { useForm, useOnLeave } from "@/components/use-form";
import {
  createUser,
  type PasswordResult,
  resetPassword,
  setDisabled,
  signOutEverywhere,
} from "./actions";

export function AddPerson() {
  const { result, pending, onSubmit } = useForm(createUser, { clear: true });
  const id = useId();
  return (
    <div className="stack" style={{ gap: 14 }}>
      <form onSubmit={onSubmit} className="add-person">
        <div className="field">
          <label htmlFor={`${id}-name`}>Name</label>
          <input
            id={`${id}-name`}
            name="name"
            className="input"
            required
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-number`}>Student number, 9 digits</label>
          <input
            id={`${id}-number`}
            name="studentNumber"
            className="input num"
            required
            inputMode="numeric"
            pattern="\d{9}"
            maxLength={9}
            title="Exactly 9 digits, no dash"
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-role`}>Role</label>
          <select
            id={`${id}-role`}
            name="role"
            className="input"
            defaultValue="student"
          >
            <option value="student">Student</option>
            <option value="coach">Problem setter</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-password`}>First password</label>
          <input
            id={`${id}-password`}
            name="password"
            className="input"
            minLength={8}
            placeholder="Empty: made for you"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <button type="submit" className="button primary" disabled={pending}>
          <Label
            text={pending ? "Adding…" : "Add"}
            options={["Adding…", "Add"]}
          />
        </button>
      </form>
      <div aria-live="polite">
        {result?.ok === false && <p className="error-text">{result.error}</p>}
        {result?.ok && (
          <div className="note arrive row">
            <span className="ok-text">
              <Tick />
              {result.name} can sign in
            </span>
            <span>
              with <strong className="num">{result.studentNumber}</strong> and
            </span>
            <Secret text={result.password} />
            <span className="muted">
              Send it privately: it is not shown again.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function Secret({ text }: { text: string }) {
  return (
    <span className="secret">
      <code>{text}</code>
      <CopyButton text={text} label="Copy the password" />
    </span>
  );
}

export function RowActions({
  userId,
  disabled,
  self,
  name,
}: {
  userId: number;
  disabled: boolean;
  self: boolean;
  name: string;
}) {
  const [reset, setReset] = useState<PasswordResult | null>(null);
  const [resetting, start] = useTransition();
  useOnLeave(() => setReset(null));
  const small = "button plain small";
  return (
    <div className="row-actions">
      {reset?.ok ? (
        <span className="arrive" role="status">
          New password: <Secret text={reset.password} />
        </span>
      ) : (
        <button
          type="button"
          className={small}
          disabled={resetting}
          onClick={() => {
            if (
              confirm(
                `Reset ${name}’s password? The current one stops working and they are signed out.`,
              )
            )
              start(async () => setReset(await resetPassword(userId)));
          }}
        >
          <Label
            text={resetting ? "Resetting…" : "Reset password"}
            options={["Resetting…", "Reset password"]}
          />
        </button>
      )}
      <ActionButton
        action={signOutEverywhere.bind(null, userId)}
        label="Sign out"
        busy="Signing out…"
        className={small}
        confirm={
          self
            ? "Sign yourself out everywhere, here too? It takes up to a minute."
            : `Sign ${name} out on every device? It takes up to a minute.`
        }
      >
        <span className="ok-text small">
          <Tick />
          Signed out
        </span>
      </ActionButton>
      {!self && (
        <ActionButton
          action={setDisabled.bind(null, userId, !disabled)}
          label={disabled ? "Enable" : "Disable"}
          busy="Saving…"
          className={small}
          confirm={
            disabled
              ? undefined
              : `Disable ${name}? They are signed out, and can’t sign in until you enable them.`
          }
        />
      )}
      {reset?.ok === false && (
        <span role="alert" className="error-text">
          {reset.error}
        </span>
      )}
    </div>
  );
}
