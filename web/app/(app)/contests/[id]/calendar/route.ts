import { headers } from "next/headers";
import { contest } from "@/lib/play";
import { requireUser } from "@/lib/user";

/** The contest as a calendar file, with a reminder a quarter of an hour before. */
export async function GET(
  _: Request,
  { params }: RouteContext<"/contests/[id]/calendar">,
) {
  await requireUser();
  const c = await contest((await params).id);
  if (!c) return new Response("No such contest.", { status: 404 });
  const h = await headers();
  const url = `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}/contests/${c.id}`;
  const time = (d: Date) => d.toISOString().replace(/[-:]|\.\d{3}/g, "");
  const text = (s: string) =>
    s.replace(/[\\;,]/g, "\\$&").replace(/\r?\n/g, "\\n");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//PandAI//Contests//EN",
    "BEGIN:VEVENT",
    `UID:contest-${c.id}@pandai`,
    `DTSTAMP:${time(new Date())}`,
    `DTSTART:${time(c.start_at)}`,
    `DTEND:${time(c.end_at)}`,
    `SUMMARY:${text(c.title)}`,
    `DESCRIPTION:${text([c.description, url].filter(Boolean).join("\n\n"))}`,
    `URL:${url}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${text(c.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ];
  // Long lines go on after a line break and a space (RFC 5545, 3.1).
  const body = lines
    .map((l) => l.replace(/(.{60})(?=.)/gu, "$1\r\n "))
    .join("\r\n");
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="contest-${c.id}.ics"`,
    },
  });
}
