import "server-only";
import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";

// Pooled URL (PgBouncer) for app traffic; one pool per instance, reused across requests on Vercel Fluid compute.
export const pool = new Pool({
  // Neon URLs say sslmode=require; verify-full keeps today's checks and silences pg's deprecation warning.
  connectionString: process.env.DATABASE_URL!.replace(
    "sslmode=require",
    "sslmode=verify-full",
  ),
  max: 5,
});
pool.on("error", (error) => console.error("pg pool error", error));
attachDatabasePool(pool);
