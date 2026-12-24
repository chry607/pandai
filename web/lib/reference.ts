import "server-only";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { inflateSync } from "node:zlib";
import katex from "katex";
import { python } from "./highlight";

/* The documentation of Python and the contest's packages: content/docs.sqlite, which dev/docset.py
   writes. Its HTML holds a short list of tags, chosen there, so it can go onto a page as it is. */

let file: DatabaseSync | undefined;
const all = <T>(sql: string, ...values: (string | number)[]) => {
  file ??= new DatabaseSync(join(process.cwd(), "content/docs.sqlite"), {
    readOnly: true,
  });
  return file.prepare(sql).all(...values) as T[];
};

export type Package = {
  id: string;
  title: string;
  version: string;
  grp: string;
  line: string;
  site: string;
  license: string;
};
let sets: Package[] | undefined;
/** Python first, then the packages in ICAIC's order. */
export const packages = () =>
  (sets ??= all<Package>(
    "select id, title, version, grp, line, site, license from sets order by position",
  ).map((s) => ({ ...s })));

export function terms(id: string) {
  const [row] = all<{ terms: Uint8Array }>(
    "select terms from sets where id = ?",
    id,
  );
  return inflateSync(row.terms).toString();
}

export type Entry = { path: string; title: string; kind: string; line: string };
export type Chapter = { name: string; pages: number; guides: number };

export const chapters = (id: string) =>
  all<Chapter>(
    `select parent as name, count(*) as pages, sum(kind = 'guide') as guides
       from pages where set_id = ? group by parent order by name like ? , min(id)`,
    id,
    // The chapters somebody named, then those that are only a class.
    `${id}.%`,
  );
export const entries = (id: string, chapter: string) =>
  all<Entry>(
    "select path, title, kind, line from pages where set_id = ? and parent = ? order by id",
    id,
    chapter,
  );

/** A chapter with the path and title of each of its pages. */
export type Branch = { name: string; pages: [string, string][] };
export function tree(id: string): Branch[] {
  const pages = Map.groupBy(
    all<{ parent: string; path: string; title: string }>(
      "select parent, path, title from pages where set_id = ? order by id",
      id,
    ),
    (p) => p.parent,
  );
  return chapters(id).map(({ name }) => ({
    name,
    pages: pages.get(name)!.map((p) => [p.path, p.title]),
  }));
}

export type RefPage = {
  title: string;
  kind: string;
  parent: string;
  source: string;
  html: string;
  /** What else is described on it: the methods of a class, the functions of a module. */
  names: string[];
};
export function refPage(id: string, path: string): RefPage | null {
  const [p] = all<Omit<RefPage, "html" | "names"> & Raw>(
    "select id, title, kind, parent, source, html from pages where set_id = ? and path = ?",
    id,
    path,
  );
  if (!p) return null;
  return {
    title: p.title,
    kind: p.kind,
    parent: p.parent,
    source: new URL(
      p.source,
      packages().find((s) => s.id === id)?.site,
    ).toString(),
    html: finish(unpack(p.html)),
    names: all<{ name: string }>(
      "select name from names where page = ? and here order by rowid",
      p.id,
    ).map((n) => n.name),
  };
}
type Raw = { id: number; html: Uint8Array };

let shared: Uint8Array | undefined;
const unpack = (html: Uint8Array) => {
  shared ??= all<{ dictionary: Uint8Array }>("select dictionary from shared")[0]
    .dictionary;
  return inflateSync(html, { dictionary: shared }).toString();
};

const plain = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&");
const safe = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** What OpenCV's and SciPy's formulas use and KaTeX doesn't know. */
const MACROS = {
  "\\mbox": "\\text{#1}",
  "\\hdotsfor": "\\cdots",
  "\\fork": "\\begin{cases}#1&\\text{#2}\\\\#3&\\text{#4}\\end{cases}",
  "\\forkthree":
    "\\begin{cases}#1&\\text{#2}\\\\#3&\\text{#4}\\\\#5&\\text{#6}\\end{cases}",
  "\\vecthree": "\\begin{bmatrix}#1\\\\#2\\\\#3\\end{bmatrix}",
  "\\vecthreethree":
    "\\begin{bmatrix}#1&#2&#3\\\\#4&#5&#6\\\\#7&#8&#9\\end{bmatrix}",
  "\\cameramatrix":
    "#1=\\begin{bmatrix}f_x&0&c_x\\\\0&f_y&c_y\\\\0&0&1\\end{bmatrix}",
  "\\distcoeffs":
    "(k_1,k_2,p_1,p_2[,k_3[,k_4,k_5,k_6[,s_1,s_2,s_3,s_4[,\\tau_x,\\tau_y]]]])",
  "\\distcoeffsfisheye": "(k_1,k_2,k_3,k_4)",
};
/** MathJax takes a bare _ in names inside \text{}, KaTeX wants it escaped. */
const names = (tex: string) =>
  tex.replace(/\\(?:text|texttt|mbox)\s*\{[^{}$\\]*\}/g, (m) =>
    m.replace(/_/g, "\\_"),
  );

/** Formulas, colours in the code, and a button that copies it. */
const finish = (html: string) =>
  html
    .replace(
      /<(div|span) data-math>([\s\S]*?)<\/\1>/g,
      (_, tag: string, tex: string) =>
        katex.renderToString(names(plain(tex)), {
          macros: { ...MACROS },
          displayMode: tag === "div",
          throwOnError: false,
          strict: false,
        }),
    )
    .replace(
      /<pre( data-py)?>([\s\S]*?)<\/pre>/g,
      (_, py: string | undefined, code: string) => {
        const inner = py
          ? python(plain(code))
              .map((t) =>
                t.kind
                  ? `<span data-t="${t.kind}">${safe(t.text)}</span>`
                  : safe(t.text),
              )
              .join("")
          : code;
        return `<div class="code"><pre tabindex="0"><code>${inner}</code></pre>${
          py ? '<button type="button" class="copy" data-copy>Copy</button>' : ""
        }</div>`;
      },
    );

/* ── Finding ──────────────────────────────────────────────────────────────── */

export type Found = {
  href: string;
  title: string;
  set: string;
  kind: string;
  line: string | null;
};
type Hit = {
  set_id: string;
  path: string;
  here: number;
  name: string;
  kind: string;
  line: string | null;
};
const found = (h: Hit): Found => ({
  href: `/docs/${h.set_id}/${h.path}${h.here ? `#${h.name}` : ""}`,
  title: h.name,
  set: packages().find((s) => s.id === h.set_id)?.title ?? h.set_id,
  kind: h.kind,
  line: h.line,
});

/** The way everybody imports them. */
const SHORT: Record<string, string> = {
  np: "numpy",
  pd: "pandas",
  pl: "polars",
  pa: "pyarrow",
  plt: "matplotlib.pyplot",
  sns: "seaborn",
  px: "plotly.express",
  go: "plotly.graph_objects",
  nn: "torch.nn",
  F: "torch.nn.functional",
  lgb: "lightgbm",
  xgb: "xgboost",
  A: "albumentations",
};
const like = (s: string) => s.replace(/[\\%_]/g, "\\$&");

/** Functions, classes, methods and guides with every piece of the query in their name. */
export function findNames(query: string, only = "", limit = 20): Found[] {
  const text = query
    .trim()
    .replace(/[()]+$/, "")
    .replace(/^(\w+)\./, (m, s: string) => (SHORT[s] ? `${SHORT[s]}.` : m));
  const parts = text.split(/\s+/).filter(Boolean).slice(0, 6);
  if (parts.length === 0) return [];
  const last = like(parts[parts.length - 1]);
  return all<Hit>(
    `select p.set_id, p.path, n.here, n.name, n.kind, coalesce(n.line, p.line) as line
       from names n join pages p on p.id = n.page
      where ${parts.map(() => "n.name like ? escape '\\'").join(" and ")}
        and (? = '' or p.set_id = ?)
      order by n.name = ? desc, n.name like ? escape '\\' desc,
               n.name like ? escape '\\' or n.name like ? escape '\\' desc,
               n.kind = 'guide', length(n.name), n.name
      limit ?`,
    ...parts.map((p) => `%${like(p)}%`),
    only,
    only,
    text,
    `%.${last}`,
    `%.${last}%`,
    `${last}%`,
    limit,
  ).map(found);
}

/** Pages with all the words in their text, the ones that are most about them first. */
export function findText(query: string, only = "", limit = 20): Found[] {
  const words = query.match(/[\p{L}\d_]+/gu)?.slice(0, 8);
  if (!words) return [];
  return all<Hit>(
    `select p.set_id, p.path, 0 as here, p.title as name, p.kind, p.line
       from words w join pages p on p.id = w.rowid
      where words match ? and (? = '' or p.set_id = ?)
      order by bm25(words, 6.0, 1.0) * iif(p.kind = 'guide', 1, 1.2) limit ?`,
    words.map((w) => `"${w}"`).join(" "),
    only,
    only,
    limit,
  ).map(found);
}
