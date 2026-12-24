/* Just enough colour for the Python in the docs and the forum. */

const TOKENS =
  /(#[^\n]*)|((?:\b[rbfuRBFU]{1,2})?(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'))|\b(and|as|assert|async|await|break|class|continue|def|del|elif|else|except|finally|for|from|global|if|import|in|is|lambda|nonlocal|not|or|pass|raise|return|try|while|with|yield|None|True|False)\b|\b(\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?)\b/g;
const KINDS = ["comment", "string", "keyword", "number"] as const;

export type Token = { text: string; kind?: (typeof KINDS)[number] };

export function python(code: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  for (const m of code.matchAll(TOKENS)) {
    if (m.index > at) out.push({ text: code.slice(at, m.index) });
    out.push({
      text: m[0],
      kind: KINDS[m.slice(1).findIndex((g) => g !== undefined)],
    });
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push({ text: code.slice(at) });
  return out;
}
