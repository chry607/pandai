import { functionBaseUrl } from "@neon/env";
import { connection } from "next/server";
import { pool } from "@/lib/db";

// Health check for Postgres and the `hello` Neon Function. Anyone may open it, so what went wrong
// is only in the log: an error message can name the database's host.
export async function GET() {
  await connection(); // always run at request time, never prerendered
  const status: Record<string, string> = {};
  try {
    const { rows } = await pool.query<{ version: string }>("select version()");
    status.postgres = rows[0].version.split(" on ")[0];
  } catch (error) {
    console.error("status: postgres", error);
    status.postgres = "error";
  }
  try {
    const res = await fetch(functionBaseUrl("hello"), { cache: "no-store" });
    status.function = res.ok ? await res.text() : `error: HTTP ${res.status}`;
  } catch (error) {
    console.error("status: function", error);
    status.function = "error";
  }
  const ok = Object.values(status).every((v) => !v.startsWith("error"));
  return Response.json(status, { status: ok ? 200 : 503 });
}
