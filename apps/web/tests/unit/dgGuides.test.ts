import { describe, expect, test } from "vitest";
import {
  cellFilter, guideCells, guideStatus, isPlainMatch, isValidSlug, keyLabel, parseLinks, reportUrl, RESULT_LABEL,
} from "@/lib/dgGuides";
import type { DgGuide, DgGuideSummary } from "@/lib/dgTypes";

const counts = { match: 0, mismatch: 0, source_needed: 0, needs_judgement: 0, not_in_reference: 0, checklist: 0 };
const g = (o: Partial<DgGuideSummary> = {}): DgGuideSummary => ({
  id: "g1", name: "Guide", authority: "council", authority_slug: "x", state: "WA", uploaded_on: "2026-12-01",
  readable: true, rows_confirmed_by: null, published_on: null, edition: 1, updated_on: "2026-12-01", rows: 2, cells: 6, decided: 0, counts, ...o,
});

describe("guideStatus", () => {
  test("unreadable guides come first", () => {
    expect(guideStatus(g({ readable: false, published_on: "2026-12-02" }))).toBe("Text not readable");
  });
  test("published shows the date", () => {
    expect(guideStatus(g({ published_on: "2026-12-02" }))).toBe("Published 2026-12-02");
  });
  test("decided cells mean in review", () => {
    expect(guideStatus(g({ decided: 1 }))).toBe("In review");
  });
  test("nothing yet is not checked", () => {
    expect(guideStatus(g())).toBe("Not checked");
  });
});

describe("RESULT_LABEL", () => {
  test("covers the six engine statuses", () => {
    expect(RESULT_LABEL).toEqual({
      match: "Matches R-Codes", mismatch: "Differs from R-Codes", source_needed: "Source needed",
      needs_judgement: "Needs judgement", not_in_reference: "Not in reference", checklist: "Checklist (no figure)",
    });
  });
});

describe("parseLinks", () => {
  test("turns label | url lines into links and drops blanks", () => {
    expect(parseLinks("Council site | https://example.org\n\n  \n")).toEqual([{ label: "Council site", url: "https://example.org" }]);
  });
  test("drops lines without an http(s) url", () => {
    expect(parseLinks("a | ftp://x\nnope\nb | http://y.test")).toEqual([{ label: "b", url: "http://y.test" }]);
  });
});

describe("isValidSlug", () => {
  test("lower-case letters, digits and hyphens only", () => {
    expect(isValidSlug("city-of-x-2")).toBe(true);
    expect(isValidSlug("City")).toBe(false);
    expect(isValidSlug("")).toBe(false);
  });
});

describe("keyLabel", () => {
  test("humanises engine keys with units", () => {
    expect(keyLabel("primary_street_setback_m")).toBe("Primary street setback (m)");
    expect(keyLabel("outdoor_living_min_m2")).toBe("Outdoor living min (m²)");
    expect(keyLabel("open_space_min_pct")).toBe("Open space min (%)");
  });
});

const res = (status: "match" | "mismatch") => ({ status, guide: 1, rcodes: 1, unit: "m", table: "T", clause: "c", page: 1, note: "" });
const guide = {
  rows: [{
    id: "r1", item: "A", sub: "", key: null, values: { R20: "1m", R40: "2m" }, principle: "", reference: "", guide_status: "", page: 1,
    results: { R20: res("match"), R40: res("mismatch") },
    review: { R40: { decision: "accept", value: "2m", citation: "x", note: null, by: "u", on: "d" } },
  }],
} as unknown as DgGuide;

describe("guideCells and cellFilter", () => {
  test("one cell per row and code", () => {
    expect(guideCells(guide).map((c) => c.code)).toEqual(["R20", "R40"]);
  });
  test("attention hides matches and decided cells", () => {
    const cells = guideCells(guide);
    expect(cells.filter(cellFilter("attention"))).toHaveLength(0);
    expect(cells.filter(cellFilter("mismatch"))).toHaveLength(1);
    expect(cells.filter(cellFilter("undecided")).map((c) => c.code)).toEqual(["R20"]);
    expect(cells.filter(cellFilter("all"))).toHaveLength(2);
  });
});

describe("isPlainMatch and the checklist filter", () => {
  const cellOf = (status: string, extra = "", decided = false) => ({
    r: guide.rows[0], code: "R20", res: { ...res("match"), status, extra } as DgGuide["rows"][0]["results"][string],
    dec: decided ? { decision: "accept", value: null, citation: null, note: null, by: "u", on: "d" } : undefined,
  });
  test("only undecided matches whose text adds nothing", () => {
    expect(isPlainMatch(cellOf("match"))).toBe(true);
    expect(isPlainMatch(cellOf("match", "(2.0m under LPP 3.3.22)"))).toBe(false);
    expect(isPlainMatch(cellOf("match", "", true))).toBe(false);
    expect(isPlainMatch(cellOf("mismatch"))).toBe(false);
  });
  test("checklist filter picks checklist cells only", () => {
    expect(cellFilter("checklist")(cellOf("checklist"))).toBe(true);
    expect(cellFilter("checklist")(cellOf("needs_judgement"))).toBe(false);
  });
});

test("reportUrl goes through the proxy and encodes the id", () => {
  expect(reportUrl("a-1")).toBe("/api/designguard/guides/a-1/report.pdf");
  expect(reportUrl("a-1", "R-MD40")).toBe("/api/designguard/guides/a-1/report.pdf?code=R-MD40");
  expect(reportUrl("a/b")).toBe("/api/designguard/guides/a%2Fb/report.pdf");
  expect(reportUrl("a-1", undefined, true)).toBe("/api/designguard/guides/a-1/report.pdf?format=detailed");
  expect(reportUrl("a-1", "R40-R60", true)).toBe("/api/designguard/guides/a-1/report.pdf?code=R40-R60&format=detailed");
});
