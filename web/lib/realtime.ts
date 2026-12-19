import "server-only";
import { createRealtime, rawSql } from "@neon/realtime/server";

export const realtime = createRealtime({
  secret: process.env.NEON_REALTIME_SECRET!,
  db: new URL(process.env.DATABASE_URL!).pathname.slice(1),
});

export type Profile = { id: string; name: string; email: string };

// The caller's own row only: userId always comes from the server session, never from the request.
export function profileQuery(userId: string) {
  return rawSql<Profile>(
    `SELECT id, name, email FROM neon_auth."user" WHERE id = $1`,
    [userId],
  );
}
