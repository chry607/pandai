"use client";
import { useState } from "react";

export type Choice = { id: string; title: string; note: string };

/** Problems to tick. The form gets `problem` in the order they were ticked in; chosen ones come first. */
export function PickList({
  choices,
  first,
  mark,
}: {
  choices: Choice[];
  first: string[];
  /** What stands before the chosen one at a place, counted from 0. */
  mark: (i: number) => string;
}) {
  const [picked, setPicked] = useState(first);
  const ordered = [
    ...picked.flatMap((p) => choices.find((c) => c.id === p) ?? []),
    ...choices.filter((c) => !picked.includes(c.id)),
  ];
  return (
    <ul className="choices">
      {ordered.map((c) => {
        const at = picked.indexOf(c.id);
        return (
          <li key={c.id}>
            <label className="check">
              <input
                type="checkbox"
                name="problem"
                value={c.id}
                checked={at >= 0}
                onChange={(e) =>
                  setPicked((p) =>
                    e.target.checked
                      ? [...p, c.id]
                      : p.filter((x) => x !== c.id),
                  )
                }
              />
              <span className="choice-letter">{at >= 0 && mark(at)}</span>
              <span>
                {c.title}
                <span className="sub">{c.note}</span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
