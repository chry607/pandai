"use client";
import { useId } from "react";
import {
  announce,
  answerQuestion,
  askQuestion,
  type Done,
} from "@/app/(app)/actions";
import { Label, Tick } from "./motion";
import { useForm } from "./use-form";

type Option = { id: string; title: string };

function Result({ result, ok }: { result: Done | null; ok: string }) {
  return (
    <span aria-live="polite" className="small">
      {result?.ok && (
        <span className="ok-text arrive">
          <Tick />
          {ok}
        </span>
      )}
      {result?.ok === false && (
        <span className="error-text">{result.error}</span>
      )}
    </span>
  );
}

function About({ problems, id }: { problems: Option[]; id: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>About</label>
      <select id={id} name="task" className="input" defaultValue="">
        <option value="">The contest</option>
        {problems.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
          </option>
        ))}
      </select>
    </div>
  );
}

/** A student's question, or a setter's announcement to everyone. */
export function WriteForm({
  contestId,
  problems,
  setter,
}: {
  contestId: string;
  problems: Option[];
  setter: boolean;
}) {
  const id = useId();
  const f = useForm((setter ? announce : askQuestion).bind(null, contestId), {
    clear: true,
  });
  const name = setter ? "message" : "question";
  const idle = setter ? "Announce" : "Ask";
  return (
    <form onSubmit={f.onSubmit} className="form" style={{ gap: 14 }}>
      <About problems={problems} id={`${id}-about`} />
      <div className="field">
        <label htmlFor={`${id}-text`}>
          {setter ? "Announcement" : "Question"}
        </label>
        <textarea
          id={`${id}-text`}
          name={name}
          className="input"
          maxLength={2000}
          required
          aria-describedby={`${id}-note`}
        />
        <p id={`${id}-note`} className="field-note">
          {setter
            ? "Everyone in the contest sees it."
            : "Only problem setters see it, unless they answer it for everyone."}
        </p>
      </div>
      <div className="row between">
        <button type="submit" className="button primary" disabled={f.pending}>
          <Label
            text={f.pending ? "Sending…" : idle}
            options={["Sending…", idle]}
          />
        </button>
        <Result result={f.result} ok={setter ? "Announced" : "Sent"} />
      </div>
    </form>
  );
}

/** A setter's answer, to the person who asked or to everyone. */
export function AnswerForm({
  id: question,
  answer,
  isPublic,
}: {
  id: string;
  answer: string | null;
  isPublic: boolean;
}) {
  const id = useId();
  const f = useForm(answerQuestion.bind(null, question));
  const idle = answer === null ? "Answer" : "Change the answer";
  return (
    <form onSubmit={f.onSubmit} className="stack" style={{ gap: 10 }}>
      <label htmlFor={id} className="sr-only">
        Answer
      </label>
      <textarea
        id={id}
        name="answer"
        className="input"
        maxLength={2000}
        defaultValue={answer ?? ""}
        required
      />
      <div className="row between">
        <label className="check">
          <input type="checkbox" name="public" defaultChecked={isPublic} />
          Show it to everyone
        </label>
        <div className="row">
          <Result result={f.result} ok="Saved" />
          <button type="submit" className="button small" disabled={f.pending}>
            <Label
              text={f.pending ? "Sending…" : idle}
              options={["Sending…", idle]}
            />
          </button>
        </div>
      </div>
    </form>
  );
}
