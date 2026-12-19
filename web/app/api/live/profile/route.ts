import { auth } from "@/lib/auth/server";
import { profileQuery, realtime } from "@/lib/realtime";

// Renews the sealed live query for the signed-in user (called by useLiveQuery's refreshQuery).
export async function POST(request: Request) {
  const { data: session } = await auth.getSession();
  if (!session?.user)
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { userId?: unknown };
  // Refuse renewals from a page that was loaded for a different user.
  if (body.userId !== session.user.id)
    return Response.json({ error: "Session changed" }, { status: 401 });
  return Response.json(
    await realtime.seal({ query: profileQuery(session.user.id) }),
  );
}
