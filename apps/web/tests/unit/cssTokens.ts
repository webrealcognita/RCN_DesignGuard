export type TokenSet = { light: Record<string, string>; dark: Record<string, string> };

/** Strip comments, then walk top-level blocks only (nested @media blocks are skipped whole). */
export function readCssTokens(css: string): TokenSet {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: TokenSet = { light: {}, dark: {} };
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf("{", i);
    if (open < 0) break;
    const selector = src.slice(i, open).replace(/\s+/g, " ").trim();
    let depth = 1;
    let j = open + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}") depth--;
      j++;
    }
    const body = src.slice(open + 1, j - 1);
    const target = selector === ":root" ? out.light : selector === ':root[data-theme="dark"]' ? out.dark : null;
    if (target) {
      for (const m of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) {
        target[m[1]] = m[2].replace(/\s+/g, " ").trim();
      }
    }
    i = j;
  }
  return out;
}
