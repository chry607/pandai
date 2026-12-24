"use client";
import { useId } from "react";
import { Label } from "@/components/motion";
import { type Choice, PickList } from "@/components/pick-list";
import { useForm } from "@/components/use-form";
import { savePlan } from "./actions";

export function PlanForm({
  values,
  choices,
}: {
  values: {
    id?: string;
    title: string;
    description: string;
    /** yyyy-mm-dd, or "". */
    due: string;
    problems: string[];
  };
  choices: Choice[];
}) {
  const id = useId();
  const { result, pending, onSubmit } = useForm(savePlan);
  const idle = values.id ? "Save changes" : "Create the plan";
  return (
    <form onSubmit={onSubmit} className="contest-form">
      {values.id && <input type="hidden" name="id" value={values.id} />}
      <div className="form">
        <div className="field">
          <label htmlFor={`${id}-title`}>Title</label>
          <input
            id={`${id}-title`}
            name="title"
            className="input"
            defaultValue={values.title}
            required
            maxLength={200}
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-text`}>What it is for</label>
          <textarea
            id={`${id}-text`}
            name="description"
            className="input"
            rows={3}
            maxLength={5000}
            defaultValue={values.description}
            aria-describedby={`${id}-text-note`}
          />
          <p id={`${id}-text-note`} className="field-note">
            Optional. Markdown works, so you can link to the docs.
          </p>
        </div>
        <div className="field" style={{ maxWidth: "14rem" }}>
          <label htmlFor={`${id}-due`}>To be done by</label>
          <input
            id={`${id}-due`}
            name="due"
            type="date"
            className="input num"
            defaultValue={values.due}
            aria-describedby={`${id}-due-note`}
          />
          <p id={`${id}-due-note`} className="field-note">
            Optional. The end of that day, Manila time.
          </p>
        </div>
      </div>
      <fieldset className="form">
        <legend>Problems</legend>
        <p className="field-note">
          Tick them in the order students should take them. One that is not open
          for practice joins the plan the day it opens.
        </p>
        {choices.length === 0 ? (
          <p className="empty">
            <strong>There are no problems yet.</strong>
            Publish one first.
          </p>
        ) : (
          <PickList
            choices={choices}
            first={values.problems}
            mark={(i) => String(i + 1)}
          />
        )}
      </fieldset>
      <div className="row">
        <button type="submit" className="button primary" disabled={pending}>
          <Label
            text={pending ? "Saving…" : idle}
            options={["Saving…", idle]}
          />
        </button>
        {result?.ok === false && (
          <span className="error-text" role="alert">
            {result.error}
          </span>
        )}
      </div>
    </form>
  );
}
