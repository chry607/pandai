import "server-only";
import about from "@/content/guides/about.md";
import coach from "@/content/guides/coach.md";
import contest from "@/content/guides/contest.md";
import packages from "@/content/guides/packages.md";
import students from "@/content/guides/students.md";
import syllabus from "@/content/guides/syllabus.md";
import ai from "@/content/syllabus/ai.md";
import classical from "@/content/syllabus/classical.md";
import deepLearning from "@/content/syllabus/deep-learning.md";
import graphs from "@/content/syllabus/graphs.md";
import language from "@/content/syllabus/language.md";
import llm from "@/content/syllabus/llm.md";
import math from "@/content/syllabus/math.md";
import programming from "@/content/syllabus/programming.md";
import rl from "@/content/syllabus/rl.md";
import timeSeries from "@/content/syllabus/time-series.md";
import vision from "@/content/syllabus/vision.md";
import { USING_HREF } from "@/lib/home";
import { forThisSite } from "@/lib/site";
import { SYLLABUS, type Topic } from "@/lib/syllabus";

/* The syllabus, the guides and the pages about PandAI: Markdown in content/, one file for each page, "## " for each part of it. */

export type Part = {
  slug: string;
  title: string;
  /** What the syllabus asks for, where the part is one of its topics. */
  topic?: Topic;
  text: string;
};
export type Doc = {
  slug: string;
  href: string;
  title: string;
  group: "Topics" | "Guides" | "PandAI";
  intro: string;
  parts: Part[];
};

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");

function split(text: string) {
  const [intro, ...parts] = text.replace(/^# .*\n/, "").split(/^## /m);
  return {
    intro,
    parts: parts.map((p): Part => {
      const end = p.indexOf("\n");
      const title = p.slice(0, end).trim();
      return { slug: slug(title), title, text: p.slice(end + 1) };
    }),
  };
}

const page = (
  href: string,
  title: string,
  text: string,
  group: Doc["group"] = "Guides",
): Doc => ({
  slug: href.split("/").at(-1)!,
  href,
  title,
  group,
  ...split(forThisSite(text)),
});

const AREAS: Record<string, string> = {
  math,
  programming,
  ai,
  classical,
  "deep-learning": deepLearning,
  rl,
  vision,
  language,
  llm,
  "time-series": timeSeries,
  graphs,
};

/** What /docs opens with. */
export const PACKAGES = page("/docs", "Package docs", packages);

export const ABOUT = page("/about", "About PandAI", about, "PandAI");
/** Also what somebody sees after signing in for the first time (lib/landing.ts). */
export const USING = page(USING_HREF, "Using PandAI", students, "PandAI");

/** The pages of /syllabus. */
export const DOCS: Doc[] = [
  ...SYLLABUS.map((a): Doc => {
    const { intro, parts } = split(AREAS[a.slug]);
    return {
      slug: a.slug,
      href: `/syllabus/${a.slug}`,
      title: a.title,
      group: "Topics",
      intro,
      // In the syllabus' order. A topic without its part stops the build.
      parts: a.topics.map((t) => {
        const part = parts.find((p) => p.title === t.title);
        if (!part) throw new Error(`content/syllabus: nothing on ${t.title}`);
        return { ...part, slug: t.slug, topic: t };
      }),
    };
  }),
  page("/syllabus/syllabus", "How the syllabus works", syllabus),
  page("/syllabus/contest", "What a contest asks for", contest),
  page("/syllabus/coach", "Setting problems and contests", coach),
];

/** What the list beside the pages needs of them. */
export const contents = (docs: Doc[]) =>
  docs.map(({ href, title, group, parts }) => ({
    href,
    title,
    group,
    parts: parts.map(({ slug, title }) => ({ slug, title })),
  }));

export type Hit = { href: string; title: string; page: string; line: string };

/** Parts with words that begin with all of these, those with them in the title first. */
export function searchDocs(query: string, limit = 12): Hit[] {
  const words = query
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&"))
    .map((w) => new RegExp(`(?<![\\p{L}\\d])${w}`, "iu"));
  const has = (text: string) => words.every((w) => w.test(text));
  if (words.length === 0) return [];
  return [...DOCS, ABOUT, USING, PACKAGES]
    .flatMap((d) =>
      d.parts
        .filter((p) => has(`${d.title} ${p.title} ${p.text}`))
        .map((p) => ({
          href: `${d.href}#${p.slug}`,
          title: p.title,
          page: d.title,
          line: line(p, words),
          rank: has(p.title) ? 0 : has(`${d.title} ${p.title}`) ? 1 : 2,
        })),
    )
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit);
}

/** The first sentence, or row of a table, with one of the words in it, without the Markdown. */
function line(p: Part, words: RegExp[]) {
  const cells = (_: string, row: string) =>
    `\n${row
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean)
      .join(", ")}\n`;
  const sentences = p.text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\|[-:| ]+\|$/gm, "")
    .replace(/^\|(.*)\|$/gm, cells)
    .replace(/[*`]|^(>|[-#]+|\d+\.)( |$)/gm, "")
    .split(/(?<=[.?!:])\s+|\n{2,}/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  const hit =
    sentences.find((s) => words.some((w) => w.test(s))) ?? sentences[0] ?? "";
  return hit.length > 180 ? `${hit.slice(0, 177).trimEnd()}…` : hit;
}
