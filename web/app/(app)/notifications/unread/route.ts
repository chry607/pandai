import { unread } from "@/lib/notifications";
import { requireUser } from "@/lib/user";

/** What components/news.tsx asks for: the bell's number, and announcements to show at once. */
export async function GET() {
  return Response.json(await unread(await requireUser()));
}
