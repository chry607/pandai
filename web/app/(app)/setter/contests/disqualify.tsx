"use client";
import { useState } from "react";
import { Label } from "@/components/motion";
import { useForm } from "@/components/use-form";
import { disqualify } from "./actions";

/** Asks for the reason in place: the participant sees it. */
export function Disqualify({
  contest,
  id,
  name,
}: {
  contest: string;
  id: string;
  name: string;
}) {
  const [open, setOpen] = useState(false);
  const { result, pending, onSubmit } = useForm(
    disqualify.bind(null, contest, id),
  );
  if (!open)
    return (
      <button
        type="button"
        className="button plain small"
        aria-label={`Disqualify ${name}`}
        onClick={() => setOpen(true)}
      >
        Disqualify
      </button>
    );
  return (
    <form
      onSubmit={onSubmit}
      onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
      className="stack arrive"
      style={{ flex: "1 1 100%", gap: 8, textAlign: "left" }}
    >
      <label className="field">
        <span className="label">Reason, which {name} will see</span>
        <input
          name="reason"
          className="input"
          maxLength={500}
          required
          // The field appears because of the click that asked for it.
          autoFocus
        />
      </label>
      {result?.ok === false && (
        <p role="alert" className="error-text">
          {result.error}
        </p>
      )}
      <div className="row" style={{ justifyContent: "flex-end" }}>
        <button
          type="button"
          className="button plain small"
          onClick={() => setOpen(false)}
        >
          Cancel
        </button>
        <button
          type="submit"
          className="button small danger"
          disabled={pending}
        >
          <Label
            text={pending ? "Saving…" : "Disqualify"}
            options={["Saving…", "Disqualify"]}
          />
        </button>
      </div>
    </form>
  );
}
