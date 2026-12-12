import { expect, test } from "vitest";
import { aiInstruction } from "@/lib/qgAi";
import {
  measuresHref, parseClient, parsePeriod, PERIODS, SOURCE, STATUS, targetError, targetHint, valueText,
} from "@/lib/qgMeasures";
import type { RoundAi } from "@/lib/qgTypes";

test("period: 30 or 90 days, anything else is all time", () => {
  expect(parsePeriod("30")).toBe(30);
  expect(parsePeriod("90")).toBe(90);
  expect(parsePeriod(["90", "30"])).toBe(90);
  for (const v of [undefined, "", "7", "all", "30 ", "-30"]) expect(parsePeriod(v)).toBeNull();
  expect(PERIODS.map((p) => p.label)).toEqual(["All time", "Last 30 days", "Last 90 days"]);
});

test("client: trimmed, blank or over 150 characters is all clients", () => {
  expect(parseClient("  Demo Homes (fictional) ")).toBe("Demo Homes (fictional)");
  expect(parseClient("   ")).toBeNull();
  expect(parseClient(undefined)).toBeNull();
  expect(parseClient("x".repeat(151))).toBeNull();
});

test("the page address carries only the filters that are set", () => {
  expect(measuresHref(null, null)).toBe("/quality-gate/measures");
  expect(measuresHref(30, null)).toBe("/quality-gate/measures?days=30");
  expect(measuresHref(90, "Demo Homes & Co")).toBe("/quality-gate/measures?days=90&client=Demo+Homes+%26+Co");
});

test("no data reads No data yet, never 0% or 100%", () => {
  for (const unit of ["count", "rate", "days"] as const) expect(valueText({ value: null, unit })).toBe("No data yet");
  expect(STATUS.NO_DATA.label).toBe("No data yet");
  expect(valueText({ value: 0, unit: "rate" })).toBe("0%");
  expect(valueText({ value: 1, unit: "rate" })).toBe("100%");
  expect(valueText({ value: 10 / 13, unit: "rate" })).toBe("76.9%");
  expect(valueText({ value: 0, unit: "count" })).toBe("0");
  expect(valueText({ value: 3.04, unit: "days" })).toBe("3 days");
  expect(valueText({ value: 1, unit: "days" })).toBe("1 day");
  expect(valueText({ value: 2.55, unit: "days" })).toBe("2.6 days");
});

test("labels: status tones and honest source names", () => {
  expect([STATUS.MET.label, STATUS.NOT_MET.label, STATUS.TO_AGREE.label]).toEqual(["Met", "Not met", "To agree"]);
  expect(STATUS.MET.tone).toBe("pass");
  expect(STATUS.NOT_MET.tone).toBe("fail");
  expect(SOURCE["synthetic test set"]).toBe("Synthetic test set");
  expect(SOURCE["pilot rounds"]).toBe("Pilot rounds");
});

test("targets: one number in the measure's unit, or words", () => {
  const rate = { unit: "rate", better: "higher" } as const;
  const days = { unit: "days", better: "lower" } as const;
  const count = { unit: "count", better: "lower" } as const;
  for (const ok of ["90%", "90", " 87.5 % ", "To agree", "Agree with the pilot team"]) expect(targetError(rate, ok)).toBeNull();
  for (const bad of ["At least 90%", "150%", "90 days"]) expect(targetError(rate, bad)).toMatch(/such as 90% \(higher is better\)/);
  expect(targetError(rate, "")).toBe("Use 1 to 60 characters.");
  expect(targetError(rate, "x".repeat(61))).toBe("Use 1 to 60 characters.");
  expect(targetError(days, "5 days")).toBeNull();
  expect(targetError(days, "1 day")).toBeNull();
  expect(targetError(days, "5%")).toMatch(/such as 5 days \(lower is better\)/);
  expect(targetError(count, "0")).toBeNull();
  expect(targetError(count, "1.5")).not.toBeNull();
  expect(targetHint(rate)).toMatch(/^One number such as 90% \(higher is better\)/);
});

test("the AI instruction for a change comes from the task plan, current or out of date", () => {
  const plan = {
    status: "STALE", provider: "local", model: "m", prompt_version: "v", created_at: "", created_by_name: "x", knowledge: [],
    payload: { scope_questions: [], tasks: [{ task_id: "t1", seq: 1, description: "d", discipline: "A", action: "Redraw D01", acceptance: "a", dependencies: [], clarification: "", risk: "LOW" }] },
  };
  const ai = { notes: { plan, handover: null } } as unknown as RoundAi;
  expect(aiInstruction({ ai }, "t1")?.action).toBe("Redraw D01");
  expect(aiInstruction({ ai }, "t2")).toBeUndefined();
  expect(aiInstruction({ ai: { notes: { plan: null, handover: null } } as unknown as RoundAi }, "t1")).toBeUndefined();
});
