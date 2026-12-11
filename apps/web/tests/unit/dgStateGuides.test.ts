import { expect, test } from "vitest";
import { phoneSpan, tabsFor } from "@/components/designguard/SectionTabs";
import { countsLine } from "@/components/designguard/StateGuides";
import { isStateCode, ruleHref, stateGuideHref, stateGuidePdfUrl, STATE_CODES } from "@/lib/dgStateGuides";

test("the eight states and territories", () => {
  expect(STATE_CODES).toEqual(["ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"]);
  expect(isStateCode("WA")).toBe(true);
  expect(isStateCode("wa")).toBe(false);
  expect(isStateCode("XX")).toBe(false);
});

test("links: guide page, PDF through the proxy, rule page", () => {
  expect(stateGuideHref("NSW")).toBe("/designguard/state-guides/NSW");
  expect(stateGuidePdfUrl("WA")).toBe("/api/designguard/state-guides/WA/guide.pdf");
  expect(ruleHref("WA", "WA-RC-STREET-SETBACK")).toBe("/designguard/rules/WA/WA-RC-STREET-SETBACK");
  expect(ruleHref("ncc-candidates", "a b")).toBe("/designguard/rules/ncc-candidates/a%20b");
});

test("counts line", () => {
  expect(countsLine({ rules: 0, validated: 0, draft: 0, stale: 0 })).toBe("No rules yet");
  expect(countsLine({ rules: 7, validated: 2, draft: 5, stale: 0 })).toBe("7 rules · 2 validated · 5 draft");
  expect(countsLine({ rules: 3, validated: 1, draft: 1, stale: 1 })).toBe("3 rules · 1 validated · 1 draft · 1 to re-verify");
});

test("phone tab grid: rows of at most four that fill 12 columns", () => {
  const spans = (n: number) => Array.from({ length: n }, (_, i) => phoneSpan(n, i));
  expect(spans(5)).toEqual([4, 4, 4, 6, 6]);
  expect(spans(6)).toEqual([4, 4, 4, 4, 4, 4]);
  expect(spans(7)).toEqual([3, 3, 3, 3, 4, 4, 4]);
  expect(spans(8)).toEqual([3, 3, 3, 3, 3, 3, 3, 3]);
});

test("library tabs show only with library access", () => {
  const labels = (perms: string[]) => tabsFor(perms).map((t) => t.label);
  expect(labels(["designguard.view"])).toEqual(["Overview", "Actions", "Compliance guides", "State guides"]);
  expect(labels(["designguard.view", "designguard.library.view"])).toEqual(
    ["Overview", "Actions", "Rule library", "Sources", "Accuracy", "Compliance guides", "State guides"]);
});