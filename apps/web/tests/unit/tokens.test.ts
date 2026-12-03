import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { tokens } from "@/theme/tokens";
import { tokensToCss } from "@/theme/tokensCss";
import { readCssTokens } from "./cssTokens";

const css = readFileSync(new URL("../../../../services/designguard/static/styles.css", import.meta.url), "utf8");

test("light tokens match DesignGuard styles.css", () => expect(tokens.light).toEqual(readCssTokens(css).light));
test("dark tokens match DesignGuard styles.css", () => expect(tokens.dark).toEqual(readCssTokens(css).dark));
test("spot values", () => {
  expect(tokens.light.teal).toBe("#00776F");
  expect(tokens.dark.ground).toBe("#0B1C21");
  expect(tokens.light.ease).toBe("cubic-bezier(.2,.7,.2,1)");
  expect(tokens.dark["hero-eyebrow"]).toBe("#2DD67F");
});
test("tokensToCss emits both schemes", () => {
  const out = tokensToCss();
  expect(out).toContain("--teal:#00776F");
  expect(out).toContain(':root[data-theme="dark"]{');
});
