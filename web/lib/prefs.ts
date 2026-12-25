/* What somebody chose for themselves on the account page (users.prefs, plain JSON). Shared by the
   server, the browser and the small script in app/layout.tsx. */

export const THEMES = {
  dusk: "Dusk",
  day: "Day",
  system: "Like this device",
} as const;
export const ACCENTS = {
  sunset: "Sunset",
  sunflower: "Sunflower",
  acacia: "Acacia",
  lagoon: "Lagoon",
  bougainvillea: "Bougainvillea",
  chalk: "Chalk",
} as const;
/** What can be switched off. Announcements during a contest can't. */
export const NEWS = {
  contest: "Results of a contest I took part in",
  answer: "An answer to my question in a contest",
  reply: "Replies in the forum, and posts that name me",
  news: "News from the problem setters",
} as const;

export type Theme = keyof typeof THEMES;
export type Accent = keyof typeof ACCENTS;
export type News = keyof typeof NEWS;
export type Prefs = {
  theme: Theme;
  accent: Accent;
  motion: "full" | "less";
  mute: News[];
  /** My real name shows on my profile, beside the handle. */
  real_name: boolean;
};

const oneOf = <T extends object>(all: T, v: unknown, otherwise: keyof T) =>
  typeof v === "string" && Object.hasOwn(all, v) ? (v as keyof T) : otherwise;

/** Whatever is stored, or came from a form, as complete preferences. */
export function readPrefs(raw: unknown): Prefs {
  const p = (raw ?? {}) as Record<string, unknown>;
  return {
    theme: oneOf(THEMES, p.theme, "dusk"),
    accent: oneOf(ACCENTS, p.accent, "sunset"),
    motion: p.motion === "less" ? "less" : "full",
    mute: (Object.keys(NEWS) as News[]).filter(
      (k) => Array.isArray(p.mute) && p.mute.includes(k),
    ),
    real_name: p.real_name === true,
  };
}

/** The look as the cookie keeps it, for the script that runs before the first paint. */
export const lookCookie = (p: Pick<Prefs, "theme" | "accent" | "motion">) =>
  `look=${p.theme}.${p.accent}.${p.motion}; path=/; max-age=31536000; samesite=lax`;

/** Puts a look on this page at once, and in the cookie for the next. */
export function wearLook(p: Parameters<typeof lookCookie>[0]) {
  document.cookie = lookCookie(p);
  applyLook();
}

/**
 * Puts the look on <html>, from the cookie. It also runs as text in the page's head
 * (app/layout.tsx), so it uses nothing from outside itself.
 */
export function applyLook() {
  const saved = /(?:^|; )look=(\w+)\.(\w+)\.(\w+)/.exec(document.cookie);
  const on = (query: string) => matchMedia(query).matches;
  const html = document.documentElement.dataset;
  const theme = saved ? saved[1] : "dusk";
  html.theme =
    theme !== "system"
      ? theme
      : on("(prefers-color-scheme: light)")
        ? "day"
        : "dusk";
  html.accent = saved ? saved[2] : "sunset";
  html.motion =
    (saved && saved[3] === "less") || on("(prefers-reduced-motion: reduce)")
      ? "less"
      : "full";
}
