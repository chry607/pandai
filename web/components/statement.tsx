import { type Problem, statement } from "@/lib/play";
import { Prose } from "./prose";

/** The problem statement of this version. Its first heading is left out: the page shows the title. */
export async function Statement({ p }: { p: Problem }) {
  const text = await statement(p);
  if (text === null)
    return (
      <p className="empty">
        <strong>The statement could not be loaded.</strong>
        It is also in the problem’s folder, as statement.md.
      </p>
    );
  return (
    <Prose
      text={text.replace(/^\s*# .*\n/, "")}
      base={`https://huggingface.co/datasets/${p.hf_repo}/resolve/${p.hf_revision}/`}
    />
  );
}
