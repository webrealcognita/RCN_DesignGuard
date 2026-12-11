import { expect, test } from "vitest";
import { registerState } from "@/components/designguard/guides/LocalDocuments";
import { codeLabel, isReportCode } from "@/lib/dgGuides";

test("guide columns are named by code, code range with lot type, or rule", () => {
  const g = { column_labels: { "R40-R60": "Cottage / Rear-Load Lots (7.5m–10.0m Frontage)", ALL: "Key Rule" } };
  expect(codeLabel(g, "R40")).toBe("R40");
  expect(codeLabel(g, "R40-R60")).toBe("R40–R60 · Cottage / Rear-Load Lots (7.5m–10.0m Frontage)");
  expect(codeLabel({}, "R30-R40")).toBe("R30–R40");
  expect(codeLabel(g, "ALL")).toBe("Rule");
});

test("report can be limited to a code, a code range or the rule column, nothing else", () => {
  for (const ok of ["R40", "R-MD60", "R12.5", "R40-R60", "ALL", "GRZ", "SLHC", "Clause 54", "Building Regs 2018"]) {
    expect(isReportCode(ok)).toBe(true);
  }
  for (const bad of ["R40-", "R40-R60-R80", "all", "x", "R40;rm", "../R40", "GRZ/MUZ", "A b c d e"]) {
    expect(isReportCode(bad)).toBe(false);
  }
});

test("register state says whether a cited document is checked, unchecked, missing or lot-specific", () => {
  const base = { cited_as: ["PLN 3.1"], cells: [], lot_specific: false };
  const src = { id: "a", title: "PLN 3.1", issuer: "City", edition: "Not confirmed yet", status: "current", checked_on: null, checked_by: null, url: null };
  expect(registerState({ ...base, source_id: null, source: null }).text).toBe("Not in the source register");
  expect(registerState({ ...base, source_id: null, source: null, lot_specific: true }).tone).toBe("neutral");
  expect(registerState({ ...base, source_id: "a", source: src }).text).toBe("In the register, not checked yet");
  expect(registerState({ ...base, source_id: "a", source: { ...src, checked_on: "2026-12-11", checked_by: "Quinn" } }).tone).toBe("pass");
  expect(registerState({ ...base, source_id: "a", source: { ...src, status: "superseded" } }).tone).toBe("review");
});
