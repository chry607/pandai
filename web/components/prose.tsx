import Link from "next/link";
import { isValidElement, type ReactNode } from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { MENTION } from "@/lib/forum";
import { python } from "@/lib/highlight";
import { handles } from "@/lib/people";
import { CopyButton } from "./motion";

/* Markdown, wherever it comes from: a problem's statement, a post in the forum, the docs. HTML in it
   shows as text, and links go to the web, to this site or nowhere. */

const local = (url: string) => /^\/(?!\/)/.test(url);

function Code({ children }: { children?: ReactNode }) {
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children))
    return <pre>{children}</pre>;
  const text = String(children.props.children ?? "").replace(/\n$/, "");
  const isPython = /\blanguage-(python|py)\b/.test(
    children.props.className ?? "",
  );
  return (
    <div className="code">
      {/* Long lines scroll, also with the keyboard. */}
      <pre tabIndex={0}>
        <code>
          {isPython
            ? python(text).map((t, i) =>
                t.kind ? (
                  <span key={i} data-t={t.kind}>
                    {t.text}
                  </span>
                ) : (
                  t.text
                ),
              )
            : text}
        </code>
      </pre>
      <CopyButton text={text} label="Copy the code" />
    </div>
  );
}

const PARTS: Components = {
  h1: "h2",
  pre: Code,
  a: ({ href = "", children }) =>
    local(href) ? (
      <Link href={href}>{children}</Link>
    ) : (
      <a href={href} rel="noreferrer nofollow">
        {children}
      </a>
    ),
};

type Node = { type: string; value?: string; url?: string; children?: Node[] };
/** Makes @name a link, where there is such a person. Leaves code and links alone. */
const mentions = (names: Set<string>) => () =>
  function walk(node: Node) {
    // Only where there are some: a formula with `children: undefined` breaks what comes after this.
    if (!node.children) return;
    node.children = node.children.flatMap((c): Node[] => {
      if (c.type === "text" && c.value)
        // The names are every second piece.
        return c.value.split(MENTION).map((value, i) => {
          if (i % 2 === 0) return { type: "text", value };
          const text = { type: "text", value: `@${value}` };
          return names.has(value.toLowerCase())
            ? { type: "link", url: `/people/${value}`, children: [text] }
            : text;
        });
      if (c.type !== "link") walk(c);
      return [c];
    });
  };

export async function Prose({
  text,
  base,
  people = false,
}: {
  text: string;
  /** Where relative links and pictures live. Without it they are left out. */
  base?: string;
  /** Written by people: @names are links, and pictures too, so that opening a post loads nothing. */
  people?: boolean;
}) {
  const names = people && (await handles());
  return (
    <div className="statement">
      <Markdown
        remarkPlugins={[
          remarkGfm,
          remarkMath,
          ...(names ? [mentions(names) as () => (n: unknown) => void] : []),
        ]}
        rehypePlugins={[rehypeKatex]}
        components={
          people
            ? {
                ...PARTS,
                img: ({ src, alt }) => (
                  <a href={String(src)} rel="noreferrer nofollow">
                    {alt || "Picture"}
                  </a>
                ),
              }
            : PARTS
        }
        urlTransform={(url) =>
          /^(https?:|mailto:|#)/i.test(url) || (!base && local(url))
            ? url
            : /^[a-z][a-z0-9+.-]*:/i.test(url) || !base
              ? ""
              : new URL(url, base).toString()
        }
      >
        {text}
      </Markdown>
    </div>
  );
}
