import { createHmac } from "node:crypto";
import { type NextRequest, userAgent } from "next/server";
import { pool } from "@/lib/db";

// One page view, sent by <TrackViews /> with navigator.sendBeacon. Always answers 204:
// a visitor's page must never notice whether this worked.
export async function POST(request: NextRequest) {
  const ua = userAgent(request);
  if (ua.isBot || !ua.browser.name) return new Response(null, { status: 204 });
  try {
    const body = (await request.json()) as {
      path?: unknown;
      referrer?: unknown;
    };
    const path =
      typeof body.path === "string"
        ? body.path.split(/[?#]/)[0].slice(0, 200)
        : "";
    if (
      !path.startsWith("/") ||
      path.startsWith("/admin") ||
      path.startsWith("/api")
    ) {
      return new Response(null, { status: 204 });
    }
    const device =
      ua.device.type === "mobile"
        ? "mobile"
        : ua.device.type === "tablet"
          ? "tablet"
          : "desktop";
    const country =
      request.headers.get("x-vercel-ip-country")?.slice(0, 2) ?? null;
    const ip =
      request.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
    const day = new Date().toISOString().slice(0, 10);
    // A visitor is IP + browser + day, hashed with a server secret: no IP is stored, and the
    // same person gets a new id each day, so visits cannot be linked across days.
    const visitor = createHmac("sha256", process.env.NEON_AUTH_COOKIE_SECRET!)
      .update(`visitor|${day}|${ip}|${request.headers.get("user-agent") ?? ""}`)
      .digest("base64url")
      .slice(0, 22);
    await pool.query(
      "insert into page_views (path, referrer_host, country, device, visitor) values ($1, $2, $3, $4, $5)",
      [
        path,
        referrerHost(body.referrer, request.nextUrl.host),
        country,
        device,
        visitor,
      ],
    );
  } catch (e) {
    console.error("page view not recorded", e);
  }
  return new Response(null, { status: 204 });
}

// Only the site the visitor came from, and only when it is another site.
function referrerHost(referrer: unknown, ownHost: string): string | null {
  if (typeof referrer !== "string" || !referrer) return null;
  try {
    const host = new URL(referrer).host;
    return host && host !== ownHost ? host.slice(0, 100) : null;
  } catch {
    return null;
  }
}
