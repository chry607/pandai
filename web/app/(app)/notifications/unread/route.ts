import { readOn, unread } from "@/lib/notifications";
import { requireUser } from "@/lib/user";

/** What components/news.tsx asks for: the bell's number, and announcements to show at once. */
export async function GET() {
  return Response.json(await unread(await requireUser()));
}

/** The same, once what the opened page shows counts as read. */
export async function POST(req: Request) {
  const me = await requireUser();
  const body = await req.json().catch(() => null);
  if (typeof body?.path === "string") await readOn(me, body.path);
  return Response.json(await unread(me));
}
