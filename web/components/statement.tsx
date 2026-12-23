import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import "katex/dist/katex.min.css";
import { type Problem, statement } from "@/lib/play";

/** The problem statement of this version. Its first heading is left out: the page shows the title. */
export async function Statement({ p }: { p: Problem }) {
  const text = await statement(p);
  if (text === null)
    return (
      <p className="empty">
        <strong>The statement could not be loaded.</strong>
        It is also in the problem’s kit, as statement.md.
      </p>
    );
  const base = `https://huggingface.co/datasets/${p.hf_repo}/resolve/${p.hf_revision}/`;
  return (
    <div className="statement">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{ h1: "h2" }}
        // Links and pictures inside the kit; anything else must be http(s) or mail.
        urlTransform={(url) =>
          /^(https?:|mailto:|#)/i.test(url)
            ? url
            : /^[a-z][a-z0-9+.-]*:/i.test(url)
              ? ""
              : new URL(url, base).toString()
        }
      >
        {text.replace(/^\s*# .*\n/, "")}
      </Markdown>
    </div>
  );
}
