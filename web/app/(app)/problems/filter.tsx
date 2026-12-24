"use client";
import { type ReactNode, useId, useState } from "react";
import { DIFFICULTY, type Difficulty, SYLLABUS } from "@/lib/syllabus";

export type Item = {
  id: string;
  title: string;
  topics: string[];
  difficulty: Difficulty | null;
  runs: number;
  cleared: boolean;
  saved: boolean;
  /** Its row of the table. */
  row: ReactNode;
};

const SHOW: Record<string, [string, (p: Item) => boolean]> = {
  all: ["All problems", () => true],
  todo: ["Not cleared yet", (p) => !p.cleared],
  new: ["Not tried yet", (p) => p.runs === 0 && !p.cleared],
  cleared: ["Cleared", (p) => p.cleared],
  saved: ["On my list", (p) => p.saved],
};

/** The table with fields that narrow it down while one types. */
export function ProblemFilter({
  items,
  head,
  topic: first,
}: {
  items: Item[];
  head: ReactNode;
  /** From the address: links in the docs lead here with one chosen. */
  topic: string;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [show, setShow] = useState("all");
  const [difficulty, setDifficulty] = useState("");
  const [topic, setTopic] = useState(first);
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = items.filter(
    (p) =>
      SHOW[show][1](p) &&
      (!difficulty || p.difficulty === difficulty) &&
      (!topic || p.topics.includes(topic)) &&
      words.every((w) => `${p.title} ${p.id}`.toLowerCase().includes(w)),
  );
  // Only what leads somewhere.
  const areas = SYLLABUS.map((a) => ({
    ...a,
    topics: a.topics
      .map((t) => ({
        ...t,
        n: items.filter((p) => p.topics.includes(t.slug)).length,
      }))
      .filter((t) => t.n > 0 || t.slug === first),
  })).filter((a) => a.topics.length > 0);
  return (
    <div className="stack" style={{ gap: 22 }}>
      <div className="filters">
        <div className="field">
          <label htmlFor={`${id}-text`}>Name</label>
          <input
            id={`${id}-text`}
            type="search"
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label htmlFor={`${id}-show`}>Show</label>
          <select
            id={`${id}-show`}
            className="input"
            value={show}
            onChange={(e) => setShow(e.target.value)}
          >
            {Object.entries(SHOW).map(([k, [label]]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-difficulty`}>Difficulty</label>
          <select
            id={`${id}-difficulty`}
            className="input"
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
          >
            <option value="">Any</option>
            {Object.entries(DIFFICULTY).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={`${id}-topic`}>Topic</label>
          <select
            id={`${id}-topic`}
            className="input"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
          >
            <option value="">Any</option>
            {areas.map((a) => (
              <optgroup key={a.slug} label={a.title}>
                {a.topics.map((t) => (
                  <option key={t.slug} value={t.slug}>
                    {t.title} ({t.n})
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>
      </div>
      <p className="meta num" aria-live="polite">
        {shown.length} of {items.length}{" "}
        {items.length === 1 ? "problem" : "problems"}
      </p>
      {shown.length === 0 ? (
        <p className="empty">
          <strong>No problem fits all of that.</strong>
          Loosen one of the fields above.
        </p>
      ) : (
        <div className="table-box">
          <table className="table fold num">
            {head}
            <tbody>{shown.map((p) => p.row)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
