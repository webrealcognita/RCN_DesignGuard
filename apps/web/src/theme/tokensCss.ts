import { tokens, type Tokens } from "./tokens";

const decls = (o: Record<string, string>) =>
  Object.entries(o)
    .map(([k, v]) => `--${k}:${v};`)
    .join("");

/** `:root{--k:v;...}:root[data-theme="dark"]{...}` for a `<style>` in the root layout head. */
export function tokensToCss(t: Tokens = tokens): string {
  return `:root{${decls(t.light)}}:root[data-theme="dark"]{${decls(t.dark)}}`;
}
