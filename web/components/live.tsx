import type { Submission } from "@/lib/play";
import { LiveClient } from "./live-client";

/** Shows results as soon as they are there, without a reload. `always`: also what is sent from elsewhere. */
export function Live({
  rows,
  always = false,
}: {
  rows: Submission[];
  always?: boolean;
}) {
  return (
    <LiveClient
      url={
        process.env.NEON_REALTIME_SECRET
          ? process.env.NEON_REALTIME_URL
          : undefined
      }
      waiting={rows
        .filter((s) => s.status !== "done")
        .map(({ id, status }) => ({ id, status }))}
      always={always}
    />
  );
}
