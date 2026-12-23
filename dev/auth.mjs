// A local stand-in for Neon Auth, for `make demo`. Neon Auth is a hosted Better Auth, and the
// website already ships that library, so this is the same thing on this computer: the same tables
// (schema neon_auth), cookies, endpoints and JWTs.
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { pathToFileURL } from "node:url";

const web = createRequire(new URL("../web/package.json", import.meta.url));
const load = (name) => import(pathToFileURL(web.resolve(name)));
const { betterAuth } = await load("better-auth");
const { admin, jwt } = await load("better-auth/plugins");
const { toNodeHandler } = await load("better-auth/node");
const { getMigrations } = await load("better-auth/db/migration");
const pg = (await load("pg")).default;

const PORT = Number(process.env.AUTH_PORT ?? 4000);
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, options: "-c search_path=neon_auth" });
await pool.query("create schema if not exists neon_auth");

const auth = betterAuth({
  baseURL: `http://localhost:${PORT}`,
  basePath: "/auth",
  secret: "only-for-the-local-demo-only-for-the-local-demo",
  database: pool,
  emailAndPassword: { enabled: true },
  advanced: { cookiePrefix: "neon-auth", useSecureCookies: true },
  rateLimit: { enabled: false },
  plugins: [admin(), jwt()],
  trustedOrigins: ["http://localhost:*"],
  telemetry: { enabled: false },
});
await (await getMigrations(auth.options)).runMigrations();
createServer(toNodeHandler(auth)).listen(PORT, "127.0.0.1", () => console.log(`auth on http://localhost:${PORT}/auth`));
