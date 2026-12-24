"use client";
import { useState } from "react";

/** On a narrow screen the contents wait behind a button. */
export function Folding({
  children,
}: {
  children: (close: () => void) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="button docs-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide the contents" : "Show the contents"}
      </button>
      <div className="docs-list" data-open={open || undefined}>
        {children(() => setOpen(false))}
      </div>
    </>
  );
}
