import { functionBaseUrl } from "@neon/env";
import { connection } from "next/server";
import { pool } from "@/lib/db";

// Health check for Postgres and the `hello` Neon Function.
export async function GET() {
  await connection(); // always run at request time, never prerendered
  const status: Record<string, string> = {};
  try {
    const { rows } = await pool.query<{ version: string }>("select version()");
    status.postgres = rows[0].version.split(" on ")[0];
  } catch (error) {
    status.postgres = `error: ${(error as Error).message}`;
  }
  try {
    const res = await fetch(functionBaseUrl("hello"), { cache: "no-store" });
    status.function = res.ok ? await res.text() : `error: HTTP ${res.status}`;
  } catch (error) {
    status.function = `error: ${(error as Error).message}`;
  }
  const ok = Object.values(status).every((v) => !v.startsWith("error"));
  return Response.json(status, { status: ok ? 200 : 503 });
}
