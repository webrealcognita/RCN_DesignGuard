import { expect, test } from "vitest";
import { aiNotice, anyRunning, opinionLabel, runProgress, scopeLabel, sendWarning } from "@/lib/qgAi";
import type { AiRun, RoundAi } from "@/lib/qgTypes";

const run = (over: Partial<AiRun> = {}): AiRun => ({
  id: "r", kind: "READ_REDLINES", status: "RUNNING", total: 12, done: 2, provider: "local", model: "m", error: null,
  started_by: "u", started_at: "", finished_at: null, ...over,
});
const ai = (read: AiRun | null, check: AiRun | null = null): RoundAi => ({
  available: true, provider: "local", model: "m", location: "LOCAL", reason: null, runs: { read, check }, suggestions: [],
});

test("not connected, with and without a reason", () => {
  expect(aiNotice(null).tone).toBe("off");
  expect(aiNotice(null).title).toBe("AI assist: not connected");
  const n = aiNotice({ ready: false, reason: "The local model is not downloaded yet." });
  expect(n.tone).toBe("off");
  expect(n.body).toBe("The local model is not downloaded yet.");
});

test("local and Claude states", () => {
  const l = aiNotice({ ready: true, provider: "local", model: "qwen", location: "LOCAL" });
  expect(l.tone).toBe("local");
  expect(l.title).toBe("AI assist: local model on this machine");
  expect(l.body).toBe("Free; slower (about 1–3 minutes a page). Drawings never leave this machine.");
  const c = aiNotice({ ready: true, provider: "claude", model: "claude-x", location: "EXTERNAL", month_spend_usd: 1.234, cap_usd: 20 });
  expect(c.tone).toBe("claude");
  expect(c.title).toBe("AI assist: Claude (claude-x)");
  expect(c.body).toBe("$1.23 of $20.00 used this month.");
});

test("labels", () => {
  expect(scopeLabel("NONE")).toBe("No AI");
  expect(scopeLabel("LOCAL")).toBe("AI on our machines only");
  expect(scopeLabel("EXTERNAL")).toBe("AI on our machines or Claude");
  expect(opinionLabel("PASS")).toBe("AI opinion: looks done");
  expect(opinionLabel("FAIL")).toBe("AI opinion: looks missed");
  expect(opinionLabel("REVIEW")).toBe("AI opinion: unsure");
  expect(opinionLabel("SKIPPED")).toBe("AI opinion: not checked");
});

test("progress and running", () => {
  expect(runProgress(run())).toBe("AI reading page 3 of 12");
  expect(runProgress(run({ done: 12 }))).toBe("AI reading page 12 of 12");
  expect(runProgress(run({ kind: "CHECK_CHANGES", total: 5, done: 1 }))).toBe("AI checking change 2 of 5");
  expect(anyRunning(undefined)).toBe(false);
  expect(anyRunning(ai(null))).toBe(false);
  expect(anyRunning(ai(run({ status: "DONE" })))).toBe(false);
  expect(anyRunning(ai(null, run({ kind: "CHECK_CHANGES" })))).toBe(true);
});

test("sendWarning builds the text from both facts", () => {
  expect(sendWarning(0, false)).toBeNull();
  expect(sendWarning(0, true)).toBe("AI is still reading the markups. Sending now stops it.");
  expect(sendWarning(3, false)).toBe("3 AI suggestions are still undecided. Sending now closes them.");
  expect(sendWarning(1, false)).toBe("1 AI suggestion is still undecided. Sending now closes it.");
  expect(sendWarning(2, true)).toBe(
    "AI is still reading the markups. Sending now stops it. 2 AI suggestions are still undecided. Sending now closes them.",
  );
});
