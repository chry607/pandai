"use client";
/* Small moving parts, animated with anime.js. Each one shows its content without any script, and
   stays still for those who want less motion. Moves between pages are in app/styles/motion.css. */
import { animate, svg, utils, waapi } from "animejs";
import { Check, Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

const EASE = "cubicBezier(0.23, 1, 0.32, 1)";
export const reducedMotion = () =>
  document.documentElement.dataset.motion === "less"; // lib/prefs.ts

/** True after the first commit: the first render shows things as they are, without motion. */
function useMounted() {
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  return mounted;
}

/** Plays when an element appears, but not with the page itself. `dim`: the opacity it starts at. */
function useEntrance(from: string, duration: number, dim = 0) {
  const mounted = useMounted();
  return useCallback(
    (el: HTMLElement | null) => {
      if (!el || !mounted.current || reducedMotion()) return;
      waapi.animate(el, {
        opacity: [dim, 1],
        transform: [from, "translateY(0%)"],
        duration,
        ease: EASE,
      });
    },
    [mounted, from, duration, dim],
  );
}

/**
 * A button's label that slides in when it changes: "Submit" → "Uploading…". `options` lists every
 * label it can show, so the button keeps one width.
 */
export function Label({
  text,
  options = [],
}: {
  text: string;
  options?: string[];
}) {
  const enter = useEntrance("translateY(70%)", 240);
  return (
    <span className="relabel">
      {options.map((o) => (
        <span key={`size:${o}`} className="relabel-size" aria-hidden>
          {o}
        </span>
      ))}
      <span key={text} ref={enter}>
        {text}
      </span>
    </span>
  );
}

/** A number whose changed digits drop in. */
export function Digits({ value }: { value: string }) {
  // Never blank: a clock's digit changes every second.
  const enter = useEntrance("translateY(-14%)", 220, 0.5);
  return (
    <span className="digits">
      {/* One number for screen readers, not one digit after the other. */}
      <span className="sr-only">{value}</span>
      <span aria-hidden>
        {[...value].map((ch, i) => {
          const digit = /\d/.test(ch);
          return (
            // The key has the character in it, so only the digits that changed are new elements.
            // Counted from the end: 10:00 → 9:59 keeps the seconds in place.
            <span
              key={`${value.length - i}:${ch}`}
              ref={digit ? enter : undefined}
              className={digit ? "digit" : "mark"}
            >
              {ch === " " ? "\u00a0" : ch}
            </span>
          );
        })}
      </span>
    </span>
  );
}

/** A check mark that draws itself, beside a success message. */
export function Tick() {
  const draw = useCallback((path: SVGPathElement | null) => {
    if (!path || reducedMotion()) return;
    animate(svg.createDrawable(path), {
      draw: ["0 0", "0 1"],
      duration: 380,
      delay: 60,
      ease: EASE,
    });
  }, []);
  return (
    <svg className="tick" viewBox="0 0 16 16" aria-hidden>
      <path ref={draw} d="M3 8.5 6.4 11.8 13 4.6" />
    </svg>
  );
}

/** Copies `text`; the icon turns into a check for a moment. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1600);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className="copy"
      data-done={done || undefined}
      aria-label={done ? "Copied" : label}
      title={done ? "Copied" : label}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setDone(true);
      }}
    >
      <Copy aria-hidden />
      <Check aria-hidden />
    </button>
  );
}

/** One line for the terminal, or a notebook's cell with several, ready to copy. */
export function Command({
  children,
  cell,
}: {
  children: string;
  cell?: boolean;
}) {
  return (
    <div className="command" data-cell={cell || undefined}>
      <code>{children}</code>
      <CopyButton
        text={children}
        label={cell ? "Copy the cell" : `Copy: ${children}`}
      />
    </div>
  );
}

/** Marks that a result was watched while grading, so its page may celebrate once. */
export function markWatched(id: string) {
  try {
    sessionStorage.setItem(`watched:${id}`, "1");
  } catch {}
}

const COLOURS = ["var(--sun)", "var(--ink)", "var(--ok)", "#b78695", "#6c6285"];
const PIECES = 32;

/** A burst from where it sits, only for the person who watched this result arrive. */
export function Confetti({ id }: { id: string }) {
  const [on, setOn] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const key = `watched:${id}`;
    let watched = false;
    try {
      watched = sessionStorage.getItem(key) !== null;
      sessionStorage.removeItem(key);
    } catch {}
    if (!watched || reducedMotion()) return;
    const t = setTimeout(() => setOn(true), 0);
    return () => clearTimeout(t);
  }, [id]);
  useEffect(() => {
    const pieces = box.current ? [...box.current.children] : [];
    if (!on || pieces.length === 0) return;
    const angle = (i: number) => (Math.PI * 2 * i) / PIECES;
    const a = animate(pieces, {
      x: (_el: unknown, i = 0) => Math.cos(angle(i)) * utils.random(70, 170),
      y: [
        {
          to: (_el: unknown, i = 0) =>
            Math.sin(angle(i)) * utils.random(40, 110) - 50,
          duration: 600,
          ease: "out(3)",
        },
        { to: "+=90", duration: 600, ease: "in(2)" },
      ],
      rotate: () => utils.random(-300, 300),
      scale: [0.4, 1],
      opacity: [
        { to: 1, duration: 60 },
        { to: 0, delay: 650, duration: 450 },
      ],
      delay: (_el: unknown, i = 0) => (i % 4) * 25,
      onComplete: () => setOn(false),
    });
    return () => {
      a.cancel();
    };
  }, [on]);
  if (!on) return null;
  return (
    <span ref={box} className="confetti" aria-hidden>
      {Array.from({ length: PIECES }, (_, i) => (
        <span
          key={i}
          style={{
            background: COLOURS[i % COLOURS.length],
            width: 6 + (i % 3) * 2,
            height: 3 + (i % 2),
          }}
        />
      ))}
    </span>
  );
}
