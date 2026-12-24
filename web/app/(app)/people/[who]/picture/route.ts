import { pool } from "@/lib/db";
import { requireUser } from "@/lib/user";

/** Somebody's picture. Its address changes with it (?v=), so browsers may keep it. */
export async function GET(
  _: Request,
  { params }: RouteContext<"/people/[who]/picture">,
) {
  await requireUser();
  const { who } = await params;
  const { rows } = await pool.query<{ type: string; bytes: Buffer }>(
    "select type, bytes from avatars where user_id = $1",
    [/^\d{1,15}$/.test(who) ? who : null],
  );
  if (!rows[0]) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(rows[0].bytes), {
    headers: {
      "Content-Type": rows[0].type,
      "Cache-Control": "private, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
