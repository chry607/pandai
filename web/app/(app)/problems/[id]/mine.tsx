"use client";
import { Bookmark } from "lucide-react";
import { useId, useOptimistic, useTransition } from "react";
import { Label, Tick } from "@/components/motion";
import { useForm } from "@/components/use-form";
import { DIFFICULTY, type Difficulty, SYLLABUS } from "@/lib/syllabus";
import { saveNote, saveTags, setSaved } from "../actions";

export function SaveButton({ id, saved }: { id: string; saved: boolean }) {
  const [on, setOn] = useOptimistic(saved);
  const [, start] = useTransition();
  return (
    <button
      type="button"
      className="button star"
      aria-pressed={on}
      onClick={() =>
        start(async () => {
          setOn(!on);
          await setSaved(id, !on);
        })
      }
    >
      <Bookmark aria-hidden />
      {on ? "On my list" : "Put on my list"}
    </button>
  );
}

export function NoteForm({ id, note }: { id: string; note: string | null }) {
  const field = useId();
  const { result, pending, onSubmit } = useForm(saveNote.bind(null, id));
  return (
    <form onSubmit={onSubmit} className="stack" style={{ gap: 10 }}>
      <label htmlFor={field} className="sr-only">
        My notes on this problem
      </label>
      <textarea
        id={field}
        name="note"
        className="input"
        rows={4}
        maxLength={5000}
        defaultValue={note ?? ""}
        placeholder="What you tried, what to try next. Only you see this."
      />
      <div className="row">
        <button type="submit" className="button small" disabled={pending}>
          <Label
            text={pending ? "Saving…" : "Save the note"}
            options={["Saving…", "Save the note"]}
          />
        </button>
        <Saved result={result} />
      </div>
    </form>
  );
}

const Saved = ({
  result,
}: {
  result: { ok: true } | { ok: false; error: string } | null;
}) => (
  <span aria-live="polite">
    {result?.ok && (
      <span className="ok-text arrive">
        <Tick />
        Saved
      </span>
    )}
    {result?.ok === false && <span className="error-text">{result.error}</span>}
  </span>
);

/** Problem setters: what it is about. The areas with chosen topics start open. */
export function TagsForm({
  id,
  topics,
  difficulty,
}: {
  id: string;
  topics: string[];
  difficulty: Difficulty | null;
}) {
  const field = useId();
  const { result, pending, onSubmit } = useForm(saveTags.bind(null, id));
  return (
    <form onSubmit={onSubmit} className="form" style={{ gap: 14 }}>
      <div className="field">
        <label htmlFor={field}>Difficulty</label>
        <select
          id={field}
          name="difficulty"
          className="input"
          defaultValue={difficulty ?? ""}
        >
          <option value="">Not said</option>
          {Object.entries(DIFFICULTY).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <fieldset>
        <legend className="label">Topics of the syllabus</legend>
        <div className="tag-areas">
          {SYLLABUS.map((a) => {
            const n = a.topics.filter((t) => topics.includes(t.slug)).length;
            return (
              <details key={a.slug} open={n > 0}>
                <summary>
                  {a.title}
                  {n > 0 && <span className="num"> ({n})</span>}
                </summary>
                {a.topics.map((t) => (
                  <label key={t.slug} className="check">
                    <input
                      type="checkbox"
                      name="topic"
                      value={t.slug}
                      defaultChecked={topics.includes(t.slug)}
                    />
                    {t.title}
                  </label>
                ))}
              </details>
            );
          })}
        </div>
      </fieldset>
      <p className="field-note">
        Students see the topics on the problem’s page behind a cover, and can
        filter by them. A contest never shows them.
      </p>
      <div className="row">
        <button type="submit" className="button" disabled={pending}>
          <Label
            text={pending ? "Saving…" : "Save"}
            options={["Saving…", "Save"]}
          />
        </button>
        <Saved result={result} />
      </div>
    </form>
  );
}
