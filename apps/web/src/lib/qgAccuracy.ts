import type { TagTone } from "@/lib/dgFormat";
import type { AccuracyCase, AccuracyRun, AccuracyTotals, ChangeVerdict, RedlineKind, RedlineOutcome } from "@/lib/qgTypes";

/** 0.8333 → "83.3%"; null (nothing to measure) → "n/a". */
export const pct = (rate: number | null | undefined): string => (rate == null ? "n/a" : `${Math.round(rate * 1000) / 10}%`);

/** The step being worked on: "Step 3 of 18". */
export const stepText = (run: { done: number; total: number }): string =>
  `Step ${Math.min(run.done + 1, run.total)} of ${run.total}`;

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Gate badge: met only when a finished run has no silent miss, no false pass and no failed step. */
export function gateState(run: AccuracyRun): { label: string; tone: TagTone; reasons: string[] } {
  if (run.status === "RUNNING") return { label: "Running", tone: "neutral", reasons: [] };
  const t = run.totals;
  if (t.gate_met) return { label: "Gate met", tone: "pass", reasons: [] };
  const reasons: string[] = [];
  if (run.status !== "DONE") reasons.push(`The run did not finish${run.error ? `: ${run.error}` : "."}`);
  if (t.silent_misses) reasons.push(count(t.silent_misses, "silent miss", "silent misses"));
  if (t.false_passes) reasons.push(count(t.false_passes, "false pass", "false passes"));
  if (t.errors) reasons.push(count(t.errors, "failed step"));
  return { label: "Gate not met", tone: "fail", reasons };
}

export type MeasureRow = { label: string; value: string; target: string; met: boolean | null; hint: string };

/** The measures table. Gate measures have target 0 (met only once the run has finished; any miss is not met at
 * once); targets not agreed yet read "To agree". */
export function measureRows(t: AccuracyTotals): MeasureRow[] {
  const zero = (n: number) => ({ value: String(n), target: "0", met: n > 0 ? false : t.complete ? true : null });
  const agree = (value: string) => ({ value, target: "To agree", met: null });
  return [
    { label: "No silent misses", ...zero(t.silent_misses), hint: "Expected redlines the AI neither captured nor flagged" },
    { label: "No false passes", ...zero(t.false_passes), hint: "AI said PASS on a change that was missed or drawn wrong" },
    { label: "Redline capture", ...agree(pct(t.capture_rate)), hint: `${t.handled} of ${t.redlines} redlines captured, or flagged when unclear` },
    { label: "QC catch rate", ...agree(pct(t.catch_rate)), hint: `${t.caught} of ${t.to_catch} missed or wrong changes caught` },
    { label: "False alarms", ...agree(String(t.false_alarms)), hint: "AI said FAIL on a change that was done" },
    { label: "Unsure", ...agree(String(t.unsure)), hint: "AI said REVIEW on a change that was done" },
    { label: "Failed steps", ...zero(t.errors), hint: "Pages or changes the AI could not answer" },
  ];
}

/** 45.2 → "45 s"; 251.9 → "4.2 min". */
export function seconds(s: number | null | undefined): string {
  if (s == null) return "—";
  return s < 90 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`;
}

export const timing = (t: AccuracyTotals): string =>
  `Read ${seconds(t.read_seconds)} a page · check ${seconds(t.check_seconds)} a change · ${seconds(t.wall_seconds)} in all`;

export const OUTCOME: Record<RedlineOutcome, { label: string; tone: TagTone }> = {
  captured: { label: "Captured", tone: "pass" },
  flagged: { label: "Flagged", tone: "verify" },
  silent_miss: { label: "Silent miss", tone: "fail" },
  error: { label: "Not read", tone: "fail" },
};

export const VERDICT: Record<ChangeVerdict, { label: string; tone: TagTone }> = {
  confirmed: { label: "Confirmed", tone: "pass" },
  caught: { label: "Caught", tone: "pass" },
  false_pass: { label: "False pass", tone: "fail" },
  false_alarm: { label: "False alarm", tone: "review" },
  unsure: { label: "Unsure", tone: "verify" },
  error: { label: "Not checked", tone: "fail" },
};

export const KIND: Record<RedlineKind, string> = {
  clear: "Clear",
  unclear: "Unclear",
  conflict: "Conflicting",
  illegible: "Illegible",
};

export const REVISED = { done: "Done", missed: "Missed", wrong: "Drawn wrong" } as const;

const RANK: Record<TagTone, number> = { fail: 0, review: 1, verify: 2, pass: 3, neutral: 4 };

/** A case's colour: its worst redline outcome, change verdict or failed step. */
export function caseTone(c: AccuracyCase): TagTone {
  const tones: TagTone[] = [
    ...c.redlines.map((r) => OUTCOME[r.outcome].tone),
    ...c.changes.map((ch) => VERDICT[ch.verdict].tone),
    ...(c.errors.length ? (["fail"] as TagTone[]) : []),
  ];
  return tones.sort((a, b) => RANK[a] - RANK[b])[0] ?? "neutral";
}
