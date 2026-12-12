import { expect, test } from "vitest";
import { caseTone, gateState, measureRows, OUTCOME, pct, seconds, stepText, timing, VERDICT } from "@/lib/qgAccuracy";
import type {
  AccuracyCase, AccuracyChange, AccuracyRedline, AccuracyRun, AccuracyTotals, ChangeVerdict, RedlineOutcome,
} from "@/lib/qgTypes";

const totals = (over: Partial<AccuracyTotals> = {}): AccuracyTotals => ({
  redlines: 13, captured: 10, flagged: 3, silent_misses: 0, handled: 13, capture_rate: 1, changes: 9, to_catch: 2,
  caught: 2, false_passes: 0, false_alarms: 1, unsure: 2, confirmed: 4, catch_rate: 1, errors: 0, steps: 18,
  read_seconds: 104.2, check_seconds: 251.9, wall_seconds: 3204, complete: true, gate_met: true, ...over,
});
const run = (over: Partial<AccuracyRun> = {}): AccuracyRun => ({
  id: "a".repeat(32), label: "Synthetic test set (fictional)", status: "DONE", total: 18, done: 18, provider: "local",
  model: "qwen3-vl:4b-instruct", error: null, started_by: "Quinn", started_at: "2026-12-12T01:00:00+00:00",
  ended_at: "2026-12-12T02:00:00+00:00", totals: totals(), ...over,
});

test("rates as percentages; nothing to measure is n/a, never 0% or 100%", () => {
  expect(pct(0.8333)).toBe("83.3%");
  expect(pct(1)).toBe("100%");
  expect(pct(0)).toBe("0%");
  expect(pct(null)).toBe("n/a");
});

test("progress names the step being worked on", () => {
  expect(stepText({ done: 0, total: 18 })).toBe("Step 1 of 18");
  expect(stepText({ done: 17, total: 18 })).toBe("Step 18 of 18");
  expect(stepText({ done: 18, total: 18 })).toBe("Step 18 of 18");
});

test("gate badge: met, not met with the reasons, and running", () => {
  expect(gateState(run())).toEqual({ label: "Gate met", tone: "pass", reasons: [] });
  const fp = gateState(run({ totals: totals({ false_passes: 1, gate_met: false }) }));
  expect(fp.label).toBe("Gate not met");
  expect(fp.tone).toBe("fail");
  expect(fp.reasons).toEqual(["1 false pass"]);
  const many = gateState(run({ totals: totals({ silent_misses: 2, false_passes: 2, errors: 1, gate_met: false }) }));
  expect(many.reasons).toEqual(["2 silent misses", "2 false passes", "1 failed step"]);
  const stopped = gateState(run({ status: "STOPPED", error: "Stopped by Quinn.", totals: totals({ complete: false, gate_met: false }) }));
  expect(stopped.reasons).toEqual(["The run did not finish: Stopped by Quinn."]);
  expect(gateState(run({ status: "RUNNING", done: 3, totals: totals({ complete: false, gate_met: false }) }))).toEqual({
    label: "Running", tone: "neutral", reasons: [],
  });
});

test("measures: the gate rows have target 0, the rest are to agree", () => {
  const rows = measureRows(totals({ silent_misses: 1, capture_rate: 0.9231, handled: 12 }));
  expect(rows.map((r) => [r.label, r.value, r.target, r.met])).toEqual([
    ["No silent misses", "1", "0", false],
    ["No false passes", "0", "0", true],
    ["Redline capture", "92.3%", "To agree", null],
    ["QC catch rate", "100%", "To agree", null],
    ["False alarms", "1", "To agree", null],
    ["Unsure", "2", "To agree", null],
    ["Failed steps", "0", "0", true],
  ]);
  expect(rows[2].hint).toBe("12 of 13 redlines captured, or flagged when unclear");
  expect(rows[3].hint).toBe("2 of 2 missed or wrong changes caught");
  const none = measureRows(totals({ to_catch: 0, caught: 0, catch_rate: null }));
  expect(none[3].value).toBe("n/a");
});

test("measures: a zero is only 'met' once the run has finished; a miss is 'not met' at once", () => {
  const running = measureRows(totals({ complete: false, gate_met: false, silent_misses: 0, false_passes: 1, errors: 0 }));
  expect(running.filter((r) => r.target === "0").map((r) => [r.label, r.met])).toEqual([
    ["No silent misses", null],
    ["No false passes", false],
    ["Failed steps", null],
  ]);
});

test("times read as seconds or minutes", () => {
  expect(seconds(null)).toBe("—");
  expect(seconds(45.2)).toBe("45 s");
  expect(seconds(251.9)).toBe("4.2 min");
  expect(timing(totals())).toBe("Read 1.7 min a page · check 4.2 min a change · 53.4 min in all");
});

test("labels never say compliant, and a case's colour is its worst result", () => {
  const words = [...Object.values(OUTCOME), ...Object.values(VERDICT)].map((v) => v.label).join(" ");
  expect(words).not.toMatch(/compliant/i);
  const base: AccuracyCase = { id: "c01", title: "t", redlines: [], found: [], changes: [], errors: [], seconds: 1 };
  const line = (outcome: RedlineOutcome): AccuracyRedline =>
    ({ id: "r1", page: 1, kind: "clear", description: "d", keywords: ["W01"], outcome, found_as: null });
  const change = (verdict: ChangeVerdict): AccuracyChange =>
    ({ redline_id: "r1", description: "d", page: 1, revised: "done", ai_result: "PASS", verdict, explanation: "" });
  expect(caseTone({ ...base, redlines: [line("captured")], changes: [change("confirmed")] })).toBe("pass");
  expect(caseTone({ ...base, redlines: [line("flagged")] })).toBe("verify");
  expect(caseTone({ ...base, redlines: [line("captured")], changes: [change("unsure")] })).toBe("verify");
  expect(caseTone({ ...base, changes: [change("false_alarm")] })).toBe("review");
  expect(caseTone({ ...base, redlines: [line("silent_miss")] })).toBe("fail");
  expect(caseTone({ ...base, changes: [change("false_pass")] })).toBe("fail");
  expect(caseTone({ ...base, errors: ["x"] })).toBe("fail");
});
