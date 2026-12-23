// Formatting shared by server pages and client forms (no server-only imports here).

// Days are counted in the team's own time zone.
export const TZ = "Asia/Manila";

// ── formatting ─────────────────────────────────────────────────────────────────
const int = new Intl.NumberFormat("en-PH");
export const fmtInt = (n: number) => int.format(Math.round(n));
export const fmtUsd = (n: number, digits = 2) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) {
    v /= 1024;
    u++;
  }
  return `${v.toFixed(v >= 100 ? 0 : 1)} ${units[u]}`;
}
const dayFmt = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
/** "Dec 19" for a yyyy-mm-dd day. */
export const fmtDay = (day: string) =>
  dayFmt.format(new Date(`${day}T00:00:00Z`));
const stampFmt = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: TZ,
});
export const fmtStamp = (d: Date) => stampFmt.format(d);
const timeFmt = new Intl.DateTimeFormat("en-PH", {
  hour: "numeric",
  minute: "2-digit",
  timeZone: TZ,
});
/** "9:58 PM", Manila time. */
export const fmtTime = (d: Date) => timeFmt.format(d);
const dateFmt = new Intl.DateTimeFormat("en-PH", {
  weekday: "long",
  month: "long",
  day: "numeric",
  timeZone: TZ,
});
const shortFmt = new Intl.DateTimeFormat("en-PH", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: TZ,
});
/** "Oct 24, 2026" */
export const fmtShortDate = (d: Date) => shortFmt.format(d);
/** "Friday, December 25" */
export const fmtDate = (d: Date) => dateFmt.format(d);
/** How long something lasts: "3 h", "2 h 30 min", "5 days". */
export function fmtLength(ms: number) {
  const min = Math.round(ms / 60_000);
  if (min >= 2 * 1440)
    return min % 1440 === 0
      ? `${min / 1440} days`
      : `${Math.floor(min / 1440)} d ${Math.round((min % 1440) / 60)} h`;
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
}
/** Minutes into a contest as the leaderboard counts them: "1:07". */
export const fmtMinutes = (m: number) =>
  `${Math.floor(m / 60)}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
export function fmtAgo(d: Date | null) {
  if (!d) return null;
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)} d ago`;
  return fmtStamp(d);
}
/** "1 visit", "3 visits". */
export const plural = (n: number, word: string, many = word + "s") =>
  `${fmtInt(n)} ${n === 1 ? word : many}`;

/** "+3% against the 7 days before" */
export function fmtChange(now: number, before: number, days: number) {
  if (before === 0) return now === 0 ? null : `none in the ${days} days before`;
  const pct = ((now - before) / before) * 100;
  return `${pct >= 0 ? "+" : "−"}${Math.abs(pct).toFixed(0)}% against the ${days} days before`;
}

/** A score as the grader reported it: up to 4 significant digits. */
export const fmtScore = (n: number | undefined | null) =>
  n === undefined || n === null
    ? "–"
    : Math.abs(n) >= 1e4 || (n !== 0 && Math.abs(n) < 1e-3)
      ? n.toExponential(2)
      : String(Number(n.toPrecision(4)));

/** "47 s", "1 min 17 s", "15 min". */
export function fmtSeconds(seconds: number | null | undefined) {
  if (seconds === null || seconds === undefined) return "–";
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  return `${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
}
