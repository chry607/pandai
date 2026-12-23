import { ViewTransition } from "react";
import { Waiting } from "./page";

/** What is under a tab bar: crossfades when the tab changes. */
export function Tab({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="swap" exit="swap" default="none">
      <div>
        <Waiting>{children}</Waiting>
      </div>
    </ViewTransition>
  );
}
