"use client";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";
import {
  type ActionResult,
  createUser,
  type PasswordResult,
  resetPassword,
  setDisabled,
  signOutEverywhere,
} from "./actions";

export function AddUserForm() {
  const [state, action, pending] = useActionState<ActionResult, FormData>(
    createUser,
    null,
  );
  return (
    <>
      <form
        action={action}
        className="form"
        aria-describedby={state ? "add-result" : undefined}
      >
        <div className="field">
          <Label htmlFor="add-name">Name</Label>
          <Input
            id="add-name"
            name="name"
            required
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <Label htmlFor="add-sn">Student number</Label>
          <Input
            id="add-sn"
            name="studentNumber"
            required
            inputMode="numeric"
            pattern="\d{9}"
            maxLength={9}
            placeholder="202401096"
            autoComplete="off"
            aria-describedby="add-sn-hint"
          />
          <span id="add-sn-hint" className="sr-only">
            Exactly 9 digits, no dash.
          </span>
        </div>
        <div className="field">
          <Label htmlFor="add-role">Role</Label>
          <NativeSelect id="add-role" name="role" defaultValue="student">
            <NativeSelectOption value="student">Student</NativeSelectOption>
            <NativeSelectOption value="coach">
              Problem setter
            </NativeSelectOption>
          </NativeSelect>
        </div>
        <div className="field">
          <Label htmlFor="add-pw">Starting password</Label>
          <Input
            id="add-pw"
            name="password"
            type="text"
            minLength={8}
            placeholder="Leave blank to generate"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding…" : "Add user"}
        </Button>
      </form>
      <div id="add-result" aria-live="polite">
        {state?.ok === false && (
          <p className="form-result error">{state.error}</p>
        )}
        {state?.ok && (
          <p className="form-result">
            Added {state.name} ({state.role}). They sign in with{" "}
            <strong className="num">{state.studentNumber}</strong> and the
            password <span className="secret">{state.password}</span>. Send it
            to them privately; it is not shown again. They choose their own
            password the first time they sign in.
          </p>
        )}
      </div>
    </>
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
  const [reset, resetAction, resetting] = useActionState<
    PasswordResult,
    FormData
  >(resetPassword, null);
  return (
    <div>
      <div className="row-actions">
        <form
          action={resetAction}
          onSubmit={(e) => {
            if (
              !confirm(
                `Reset ${name}'s password? Their current password stops working and they are signed out.`,
              )
            )
              e.preventDefault();
          }}
        >
          <input type="hidden" name="userId" value={userId} />
          <Button type="submit" variant="ghost" size="sm" disabled={resetting}>
            {resetting ? "Resetting…" : "Reset password"}
          </Button>
        </form>
        <form action={signOutEverywhere}>
          <input type="hidden" name="userId" value={userId} />
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
        {!self && (
          <form
            action={setDisabled}
            onSubmit={(e) => {
              if (
                !disabled &&
                !confirm(
                  `Disable ${name}? They are signed out and cannot sign in until you enable them.`,
                )
              )
                e.preventDefault();
            }}
          >
            <input type="hidden" name="userId" value={userId} />
            <input type="hidden" name="disable" value={String(!disabled)} />
            <Button
              type="submit"
              variant={disabled ? "ghost" : "destructive"}
              size="sm"
            >
              {disabled ? "Enable" : "Disable"}
            </Button>
          </form>
        )}
      </div>
      {reset?.ok && (
        <p className="form-result" aria-live="polite">
          New password: <span className="secret">{reset.password}</span>
        </p>
      )}
      {reset?.ok === false && (
        <p className="form-result error">{reset.error}</p>
      )}
    </div>
  );
}
