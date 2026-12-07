import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import GradingLegend from "@/components/designguard/GradingLegend";
import { homeTotals } from "@/lib/dgHome";
import type { DgAction, DgProjectRow } from "@/lib/dgTypes";

const row = (over: Partial<DgProjectRow> = {}): DgProjectRow => ({
  id: "p", name: "Lot", state: "VIC", created: null, outcome: "ACTION_REQUIRED", address: null, suburb: null, revision: null,
  summary: { FAIL: 2, REVIEW: 1, VERIFY: 3, PASS: 4 }, job_ref: "A1-0002-26", ...over,
});
const act = (status: DgAction["status"]) => ({ status }) as DgAction;

describe("homeTotals", () => {
  test("counts FAIL, REVIEW and VERIFY across assessed projects", () => {
    const t = homeTotals([row(), row({ summary: { FAIL: 1, REVIEW: 0, VERIFY: 1, PASS: 0 } })], []);
    expect(t).toMatchObject({ assessed: 2, notAssessed: 0, fail: 3, review: 1, verify: 4 });
  });
  test("notAssessed counts outcome null and adds no findings", () => {
    const t = homeTotals([row(), row({ outcome: null, summary: null })], []);
    expect(t).toMatchObject({ assessed: 1, notAssessed: 1, fail: 2 });
  });
  test("open actions exclude Closed", () => {
    expect(homeTotals([], [act("Open"), act("Sign-off"), act("Closed")]).openActions).toBe(2);
  });
});

describe("GradingLegend", () => {
  test("describes all four grades and never says compliant", () => {
    const html = renderToStaticMarkup(createElement(GradingLegend));
    for (const s of ["FAIL", "REVIEW", "VERIFY", "PASS"]) expect(html).toContain(s);
    expect(html).not.toMatch(/\bcompliant\b/i);
  });
});
