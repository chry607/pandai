"use client";
import { X } from "lucide-react";
import { useId, useState } from "react";
import { Label, Tick } from "@/components/motion";
import { useForm } from "@/components/use-form";
import { saveContest } from "./actions";
import { TEAM_SIZE } from "./rules";

export type Choice = { id: string; title: string; note: string };
export type Person = { id: string; name: string };
type TeamValue = { name: string; members: string[] };

export type ContestValues = {
  id?: string;
  title: string;
  description: string;
  /** "2026-12-21T09:00", in the platform's time zone. */
  start: string;
  hours: number;
  minutes: number;
  freeze: number | null;
  kind: "individual" | "team";
  capCpu: number;
  capGpu: number;
  /** In contest order. */
  problems: string[];
  teams: TeamValue[];
};

const letter = (i: number) => String.fromCharCode(65 + i);

export function ContestForm({
  values,
  choices,
  left,
  people,
  stage,
}: {
  values: ContestValues;
  choices: Choice[];
  /** How many problems are not offered. */
  left: number;
  people: Person[];
  /** What can still change: see saveContest. */
  stage: "new" | "upcoming" | "running" | "over";
}) {
  const { result, pending, onSubmit } = useForm(saveContest);
  const [picked, setPicked] = useState(values.problems);
  const [kind, setKind] = useState(values.kind);
  const [teams, setTeams] = useState(values.teams);
  const id = useId();
  const started = stage === "running" || stage === "over";
  // Chosen problems first, in contest order, then the rest.
  const ordered = [
    ...picked.flatMap((p) => choices.find((c) => c.id === p) ?? []),
    ...choices.filter((c) => !picked.includes(c.id)),
  ];
  const idle = stage === "new" ? "Create the contest" : "Save changes";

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
          <label htmlFor={`${id}-note`}>Note for students</label>
          <textarea
            id={`${id}-note`}
            name="description"
            className="input"
            rows={3}
            maxLength={5000}
            defaultValue={values.description}
            aria-describedby={`${id}-note-note`}
          />
          <p id={`${id}-note-note`} className="field-note">
            Optional. They see it before the contest starts.
          </p>
        </div>
      </div>

      {stage !== "over" && (
        <Limits values={values} started={started} per={kind} />
      )}
      {!started && (
        <>
          <fieldset className="form">
            <legend>Problems</legend>
            <p className="field-note">
              Tick them in the order they should appear. Until the contest ends,
              students can’t practise them.
              {left > 0 &&
                ` ${left} more can’t be used: students have practised on them, or they are for practice only.`}
            </p>
            {choices.length === 0 ? (
              <p className="empty">
                <strong>No problem is free for a contest.</strong>
                Publish a new one first.
              </p>
            ) : (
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
                        <span className="choice-letter">
                          {at >= 0 && letter(at)}
                        </span>
                        <span>
                          {c.title}
                          <span className="sub">{c.note}</span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </fieldset>
          <fieldset className="form">
            <legend>Who competes</legend>
            <div className="row" style={{ gap: "10px 24px" }}>
              {(["individual", "team"] as const).map((k) => (
                <label key={k} className="check">
                  <input
                    type="radio"
                    name="kind"
                    value={k}
                    checked={kind === k}
                    onChange={() => setKind(k)}
                  />
                  {k === "team" ? `Teams of ${TEAM_SIZE}` : "Everyone alone"}
                </label>
              ))}
            </div>
            {kind === "team" && (
              <Teams teams={teams} onChange={setTeams} people={people} />
            )}
            <input type="hidden" name="teams" value={JSON.stringify(teams)} />
          </fieldset>
        </>
      )}

      <div className="row">
        <button type="submit" className="button primary" disabled={pending}>
          <Label
            text={pending ? "Saving…" : idle}
            options={["Saving…", idle]}
          />
        </button>
        <span aria-live="polite">
          {result?.ok && (
            <span className="ok-text arrive">
              <Tick />
              Saved
            </span>
          )}
          {result?.ok === false && (
            <span className="error-text">{result.error}</span>
          )}
        </span>
      </div>
    </form>
  );
}

function Limits({
  values,
  started,
  per,
}: {
  values: ContestValues;
  started: boolean;
  per: ContestValues["kind"];
}) {
  const id = useId();
  return (
    <>
      <fieldset className="form">
        <legend>Time</legend>
        <div className="form-row">
          <div className="field">
            <label htmlFor={`${id}-start`}>Starts</label>
            <input
              id={`${id}-start`}
              name="start"
              type="datetime-local"
              className="input num"
              defaultValue={values.start}
              disabled={started}
              required
              aria-describedby={`${id}-start-note`}
            />
            <p id={`${id}-start-note`} className="field-note">
              {started ? "Fixed: it has started." : "Manila time"}
            </p>
          </div>
          <div className="field" role="group" aria-labelledby={`${id}-length`}>
            <span className="label" id={`${id}-length`}>
              Lasts
            </span>
            <div className="amount">
              <input
                name="hours"
                type="number"
                className="input num"
                min={0}
                max={168}
                defaultValue={values.hours}
                aria-label="Hours"
              />
              <span>h</span>
              <input
                name="minutes"
                type="number"
                className="input num"
                min={0}
                max={59}
                defaultValue={values.minutes}
                aria-label="Minutes"
              />
              <span>min</span>
            </div>
          </div>
          <div className="field">
            <label htmlFor={`${id}-freeze`}>Leaderboard freeze</label>
            <div className="amount">
              <input
                id={`${id}-freeze`}
                name="freeze"
                type="number"
                className="input num"
                min={0}
                defaultValue={values.freeze ?? ""}
                aria-describedby={`${id}-freeze-note`}
              />
              <span className="nowrap">min before the end</span>
            </div>
            <p id={`${id}-freeze-note`} className="field-note">
              Empty for none. You still see everything.
            </p>
          </div>
        </div>
      </fieldset>

      <fieldset className="form">
        <legend>Submissions for each problem</legend>
        <div className="row" style={{ gap: "16px 40px", alignItems: "start" }}>
          {(
            [
              ["cap_cpu", "On a CPU problem", values.capCpu],
              ["cap_gpu", "On a GPU problem", values.capGpu],
            ] as const
          ).map(([name, label, value]) => (
            <div key={name} className="field">
              <label htmlFor={`${id}-${name}`}>{label}</label>
              <div className="amount">
                <input
                  id={`${id}-${name}`}
                  name={name}
                  type="number"
                  className="input num"
                  min={1}
                  max={100}
                  defaultValue={value}
                  required
                />
                <span className="nowrap">
                  per {per === "team" ? "team" : "person"}
                </span>
              </div>
            </div>
          ))}
        </div>
        <p className="field-note">
          Every run costs judge time, on a GPU the most.
        </p>
      </fieldset>
    </>
  );
}

function Teams({
  teams,
  onChange,
  people,
}: {
  teams: TeamValue[];
  onChange: (teams: TeamValue[]) => void;
  people: Person[];
}) {
  const taken = new Set(teams.flatMap((t) => t.members));
  const change = (i: number, t: Partial<TeamValue>) =>
    onChange(teams.map((x, j) => (j === i ? { ...x, ...t } : x)));
  const free = people.filter((p) => !taken.has(p.id)).length;
  return (
    <div className="stack" style={{ gap: 14 }}>
      {teams.length > 0 && (
        <ul className="teams">
          {teams.map((t, i) => (
            // Teams have no id until they are saved; their place in the list is what they are.
            <li key={i}>
              <input
                className="input"
                value={t.name}
                maxLength={60}
                aria-label={`Name of team ${i + 1}`}
                onChange={(e) => change(i, { name: e.target.value })}
              />
              {Array.from({ length: TEAM_SIZE }, (_, k) => (
                <select
                  key={k}
                  className="input"
                  value={t.members[k] ?? ""}
                  aria-label={`${t.name}, person ${k + 1}`}
                  onChange={(e) =>
                    change(i, {
                      members: Array.from({ length: TEAM_SIZE }, (_, j) =>
                        j === k ? e.target.value : (t.members[j] ?? ""),
                      ),
                    })
                  }
                >
                  <option value="">Choose…</option>
                  {people
                    .filter((p) => p.id === t.members[k] || !taken.has(p.id))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              ))}
              <button
                type="button"
                className="button plain icon"
                aria-label={`Remove ${t.name}`}
                title="Remove the team"
                onClick={() => onChange(teams.filter((_, j) => j !== i))}
              >
                <X aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="row">
        <button
          type="button"
          className="button"
          onClick={() =>
            onChange([
              ...teams,
              { name: `Team ${teams.length + 1}`, members: [] },
            ])
          }
        >
          Add a team
        </button>
        <span className="field-note num">
          {free} {free === 1 ? "person is" : "people are"} not on a team. Teams
          are fixed once the contest starts.
        </span>
      </div>
    </div>
  );
}
