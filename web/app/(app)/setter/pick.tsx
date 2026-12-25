"use client";
import Link from "next/link";
import { type ReactNode, useRef, useState, useTransition } from "react";
import { Label } from "@/components/motion";
import { useOnLeave } from "@/components/use-form";
import { plural } from "@/lib/format";
import { changeSeveral } from "./actions";
import { MAX_PROBLEMS } from "./contests/rules";

const AT_ONCE = 4;
const DONE = { open: "opened for practice", delete: "deleted" };

/**
 * The bank's table with a tick box on each row, and what can be done with the ticked ones. The boxes
 * belong to the form in the page, so the table itself stays on the server.
 */
export function Pick({
  all,
  fresh,
  closed,
  free,
  children,
}: {
  all: string[];
  /** Free for a contest. */
  fresh: string[];
  /** Can be opened for practice. */
  closed: string[];
  /** Can be deleted: in no contest that is still to end. */
  free: string[];
  children: ReactNode;
}) {
  const form = useRef<HTMLFormElement>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [busy, setBusy] = useState<"open" | "delete">("open");
  /** How far it has come. */
  const [step, setStep] = useState({ done: 0, of: 0 });
  const [said, setSaid] = useState<string[]>([]);
  const [pending, start] = useTransition();
  useOnLeave(() => setSaid([]));

  const picked = ticked.filter((id) => all.includes(id));
  const forContest = picked.filter((id) => fresh.includes(id));
  const toOpen = picked.filter((id) => closed.includes(id));
  const toDelete = picked.filter((id) => free.includes(id));
  const tooMany = forContest.length > MAX_PROBLEMS;

  const boxes = () =>
    form.current!.querySelectorAll<HTMLInputElement>('input[name="pick"]');
  const read = () =>
    setTicked([...boxes()].filter((b) => b.checked).map((b) => b.value));
  function tick(want: (id: string) => boolean) {
    for (const b of boxes()) b.checked = want(b.value);
    read();
  }

  function change(what: "open" | "delete", ids: string[], question: string) {
    if (!confirm(question)) return;
    setBusy(what);
    setSaid([]);
    start(async () => {
      const wrong: { id: string; why: string }[] = [];
      let broken = false;
      let done = 0;
      setStep({ done: 0, of: ids.length });
      try {
        for (let i = 0; i < ids.length; i += AT_ONCE) {
          const r = await changeSeveral(ids.slice(i, i + AT_ONCE), what);
          done += r.done;
          wrong.push(...r.wrong);
          setStep({
            done: Math.min(i + AT_ONCE, ids.length),
            of: ids.length,
          });
        }
      } catch {
        broken = true;
      }
      // Each reason once, with the problems it is about.
      const reasons = [...new Set(wrong.map((w) => w.why))].map((why) => {
        const of = wrong.filter((w) => w.why === why).map((w) => w.id);
        const names =
          of.length > 3 ? plural(of.length, "problem") : of.join(", ");
        return `${names} not ${DONE[what]}: ${why}`;
      });
      if (broken) reasons.push("The connection broke off. Try the rest again.");
      setSaid([`${plural(done, "problem")} ${DONE[what]}.`, ...reasons]);
      if (reasons.length === 0) tick(() => false);
    });
  }

  const notes = [
    forContest.length < picked.length &&
      `${picked.length - forContest.length} of them can’t go into a new contest: already practised, or in a contest now.`,
    toOpen.length < picked.length &&
      `${picked.length - toOpen.length} can’t be opened: already open, or in a contest now.`,
    toDelete.length < picked.length &&
      `${picked.length - toDelete.length} can’t be deleted: in a contest now.`,
    tooMany && `A contest holds at most ${MAX_PROBLEMS} problems.`,
  ].filter(Boolean);

  return (
    <form
      ref={form}
      onChange={read}
      onSubmit={(e) => e.preventDefault()}
      className="stack"
      style={{ gap: 14 }}
    >
      <div className="pick-bar" role="group" aria-label="Ticked problems">
        <label className="check">
          <input
            type="checkbox"
            checked={picked.length === all.length}
            ref={(el) => {
              if (el)
                el.indeterminate =
                  picked.length > 0 && picked.length < all.length;
            }}
            onChange={(e) => {
              const on = e.target.checked;
              tick(() => on);
            }}
            disabled={pending}
          />
          <span className="num" aria-live="polite">
            {picked.length === 0
              ? "Select all"
              : `${picked.length} of ${all.length} selected`}
          </span>
        </label>
        <div className="row">
          {forContest.length > 0 && !tooMany && !pending ? (
            <Link
              href={`/setter/contests/new?problems=${forContest.join(",")}`}
              className="button"
              transitionTypes={["forward"]}
            >
              Make a contest with {forContest.length}
            </Link>
          ) : (
            <button type="button" className="button" disabled>
              Make a contest
            </button>
          )}
          <button
            type="button"
            className="button num"
            disabled={pending || toOpen.length === 0}
            onClick={() =>
              change(
                "open",
                toOpen,
                `Open ${plural(toOpen.length, "problem")} for practice? Students can then download the hidden inputs. Once a student has practised a problem, no contest can use it any more.`,
              )
            }
          >
            {pending && busy === "open" ? (
              <Label text="Opening…" options={["Opening…"]} />
            ) : toOpen.length > 0 ? (
              `Open ${toOpen.length} for practice`
            ) : (
              "Open for practice"
            )}
          </button>
          <button
            type="button"
            className="button danger num"
            disabled={pending || toDelete.length === 0}
            onClick={() =>
              change(
                "delete",
                toDelete,
                `Delete ${plural(toDelete.length, "problem")}? Students and contests can’t use them any more. Results are kept, and you can restore each one later.`,
              )
            }
          >
            {pending && busy === "delete" ? (
              <Label text="Deleting…" options={["Deleting…"]} />
            ) : toDelete.length > 0 ? (
              `Delete ${toDelete.length}`
            ) : (
              "Delete"
            )}
          </button>
        </div>
        <div className="pick-note" aria-live="polite">
          {pending && (
            <p className="num">
              {step.done} of {step.of} done. Keep this page open.
            </p>
          )}
          {!pending &&
            picked.length > 0 &&
            notes.map((n) => <p key={String(n)}>{n}</p>)}
          {!pending &&
            said.map((l, i) => (
              <p key={l} className={i > 0 ? "error-text" : undefined}>
                {l}
              </p>
            ))}
        </div>
      </div>
      {children}
    </form>
  );
}
