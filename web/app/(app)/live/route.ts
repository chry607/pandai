import { createRealtime, rawSql } from "@neon/realtime/server";
import type { Graded } from "@/components/live-client";
import { requireUser } from "@/lib/user";

/**
 * What components/live-client.tsx subscribes to: the state of my latest submissions and my teams',
 * or for problem setters of everybody's. No scores: the page asks for those itself, so what a
 * student may see is decided in one place (lib/play.ts, redact).
 */
export async function POST() {
  const me = await requireUser();
  const secret = process.env.NEON_REALTIME_SECRET;
  if (!secret) return new Response(null, { status: 404 });
  const realtime = createRealtime({
    secret,
    db: new URL(process.env.DATABASE_URL!).pathname.slice(1),
  });
  const latest = "order by s.received_at desc, s.id limit 50";
  const query = me.isSetter
    ? rawSql<Graded>(
        `select s.id::text as id, s.status from submissions s where s.status <> 'uploading' ${latest}`,
        [],
      )
    : rawSql<Graded>(
        `select s.id::text as id, s.status from submissions s
          where s.status <> 'uploading' and (s.user_id = $1::bigint or s.team_id in
            (select m.team_id from contest_team_members m where m.user_id = $1::bigint)) ${latest}`,
        [String(me.id)],
      );
  // It opens this one query to whoever holds it, for a minute.
  return Response.json(await realtime.seal({ query }), {
    headers: { "Cache-Control": "no-store" },
  });
}
