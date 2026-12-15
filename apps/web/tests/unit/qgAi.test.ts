import { expect, test } from "vitest";
import {
  aiNotice, anyRunning, canCheckAgain, checkFailure, checkProgress, dependsOn, handoverControls, notReadText, opinionLabel, planControls, riskChip, runProgress, scopeLabel,
  sendWarning, showHandover, showPlan, staleText,
} from "@/lib/qgAi";
import type { AiNote, AiRun, HandoverPayload, PlanPayload, PlanTask, RoundAi, RoundDetail, RoundStatus } from "@/lib/qgTypes";

const run = (over: Partial<AiRun> = {}): AiRun => ({
  id: "r", kind: "READ_REDLINES", status: "RUNNING", total: 12, done: 2, provider: "local", model: "m", error: null,
  started_by: "u", started_at: "", finished_at: null, ...over,
});
const ai = (read: AiRun | null, check: AiRun | null = null, over: Partial<RoundAi> = {}): RoundAi => ({
  available: true, provider: "local", model: "m", location: "LOCAL", reason: null,
  runs: { read, check, plan: null, handover: null }, suggestions: [], notes: { plan: null, handover: null }, ...over,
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

test("each change check shows its own place in an AI check run", () => {
  const checks = [
    { id: "a", kind: "redline_verification" }, { id: "s", kind: "schedule" },
    { id: "b", kind: "redline_verification" }, { id: "c", kind: "redline_verification" },
  ];
  const at = (done: number) => checks.map((c) => checkProgress(run({ kind: "CHECK_CHANGES", total: 3, done }), checks, c.id));
  expect(at(0)).toEqual(["AI checking change 1 of 3", null, "Waiting for AI: change 2 of 3", "Waiting for AI: change 3 of 3"]);
  expect(at(1)).toEqual([null, null, "AI checking change 2 of 3", "Waiting for AI: change 3 of 3"]);
  expect(at(2)).toEqual([null, null, null, "AI checking change 3 of 3"]);
  expect(at(3)).toEqual([null, null, null, null]);
});

test("plan and handover runs: progress, and polling keeps going while they run", () => {
  expect(runProgress(run({ kind: "PLAN", total: 1, done: 0 }))).toBe("AI is drafting the task plan");
  expect(runProgress(run({ kind: "HANDOVER", total: 1, done: 0 }))).toBe("AI is writing the handover");
  const plan = run({ kind: "PLAN", total: 1, done: 0 });
  expect(anyRunning(ai(null, null, { runs: { read: null, check: null, plan, handover: null } }))).toBe(true);
  const handover = run({ kind: "HANDOVER", total: 1, done: 0 });
  expect(anyRunning(ai(null, null, { runs: { read: null, check: null, plan: null, handover } }))).toBe(true);
  expect(anyRunning(ai(null, null, { runs: { read: null, check: null, plan: { ...plan, status: "FAILED" }, handover: null } }))).toBe(false);
});

test("risk label and colour", () => {
  expect(riskChip("LOW")).toEqual({ label: "Low risk", color: "var(--pass)" });
  expect(riskChip("MEDIUM")).toEqual({ label: "Medium risk", color: "var(--verify)" });
  expect(riskChip("HIGH")).toEqual({ label: "High risk", color: "var(--fail)" });
});

test("stale text", () => {
  expect(staleText("plan")).toBe("Out of date: the change list changed. Regenerate.");
  expect(staleText("handover")).toBe("Out of date: the checks changed. Regenerate.");
});

const ptask = (task_id: string, seq: number, dependencies: string[] = []): PlanTask => ({
  task_id, seq, description: `change ${seq}`, discipline: "Architectural", action: "a", acceptance: "b",
  dependencies, clarification: "", risk: "LOW",
});

test("dependencies are shown by the plan's own change numbers", () => {
  const tasks = [ptask("t1", 1), ptask("t2", 2, ["t1"]), ptask("t3", 3, ["t2", "t1"])];
  expect(dependsOn(tasks[0].dependencies, tasks)).toBe("—");
  expect(dependsOn(tasks[1].dependencies, tasks)).toBe("#1");
  expect(dependsOn(tasks[2].dependencies, tasks)).toBe("#1, #2");
  expect(dependsOn(["gone"], tasks)).toBe("#?");
});

const ALL = ["qg.view", "qg.intake", "qg.draft", "qg.lead", "qg.signoff"];
const note = <P,>(payload: P): AiNote<P> => ({
  status: "READY", payload, provider: "local", model: "m", prompt_version: "v1", created_at: "", created_by_name: "U", knowledge: [],
});
type Rnd = Pick<RoundDetail, "status" | "tasks" | "checks" | "ai">;
const rnd = (status: RoundStatus, over: Partial<Rnd> = {}): Rnd => ({
  status, tasks: [{} as RoundDetail["tasks"][number]], checks: [{} as RoundDetail["checks"][number]], ai: ai(null), ...over,
});

test("plan buttons: intake or Team Leader, intake to drafting, AI ready, changes to plan", () => {
  for (const s of ["INTAKE_REVIEW", "AWAITING_CLIENT_APPROVAL", "APPROVED_FOR_DRAFTING", "IN_PROGRESS"] as const) {
    expect(planControls(rnd(s), ["qg.view", "qg.intake"]).generate).toBe(true);
    expect(planControls(rnd(s), ["qg.view", "qg.lead"]).generate).toBe(true);
    expect(planControls(rnd(s), ["qg.view", "qg.draft"])).toEqual({ generate: false, stop: false, offNotice: false });
    expect(showPlan(rnd(s))).toBe(true);
  }
  for (const s of ["READY_FOR_LEAD", "READY_FOR_QA", "READY_TO_NOTIFY", "CLOSED"] as const) {
    expect(planControls(rnd(s), ALL).generate).toBe(false);
    expect(planControls(rnd(s), ALL).offNotice).toBe(false);
    expect(showPlan(rnd(s))).toBe(false);
  }
  expect(showPlan(rnd("CLOSED", { ai: ai(null, null, { notes: { plan: note({ tasks: [], scope_questions: [] } as PlanPayload), handover: null } }) }))).toBe(true);
  expect(planControls(rnd("INTAKE_REVIEW", { tasks: [] }), ALL).generate).toBe(false);
  // AI off or no consent: the AI-off notice instead of Generate.
  const off = planControls(rnd("INTAKE_REVIEW", { ai: ai(null, null, { available: false, reason: "AI is not connected to this engine." }) }), ALL);
  expect(off).toEqual({ generate: false, stop: false, offNotice: true });
  // While it runs: Stop for those who may start it, no Generate.
  const plan = run({ kind: "PLAN", total: 1, done: 0 });
  const running = rnd("INTAKE_REVIEW", { ai: ai(null, null, { runs: { read: null, check: null, plan, handover: null } }) });
  expect(planControls(running, ["qg.intake"])).toEqual({ generate: false, stop: true, offNotice: false });
  expect(planControls(running, ["qg.draft"]).stop).toBe(false);
});

test("handover buttons: Team Leader only, at Team Leader review, with checks", () => {
  expect(handoverControls(rnd("READY_FOR_LEAD"), ["qg.view", "qg.lead"]).generate).toBe(true);
  for (const p of [["qg.intake"], ["qg.draft"], ["qg.signoff"], ["qg.view"]]) {
    expect(handoverControls(rnd("READY_FOR_LEAD"), p)).toEqual({ generate: false, stop: false, offNotice: false });
  }
  for (const s of ["IN_PROGRESS", "READY_FOR_QA", "CLOSED"] as const) {
    expect(handoverControls(rnd(s), ALL).generate).toBe(false);
    expect(showHandover(rnd(s))).toBe(false);
  }
  expect(showHandover(rnd("READY_FOR_LEAD"))).toBe(true);
  const h = note({ summary: "s", risks: [], handover: [] } as HandoverPayload);
  expect(showHandover(rnd("READY_FOR_QA", { ai: ai(null, null, { notes: { plan: null, handover: h } }) }))).toBe(true);
  expect(handoverControls(rnd("READY_FOR_LEAD", { checks: [] }), ALL).generate).toBe(false);
  const off = handoverControls(rnd("READY_FOR_LEAD", { ai: ai(null, null, { available: false }) }), ALL);
  expect(off).toEqual({ generate: false, stop: false, offNotice: true });
  const handover = run({ kind: "HANDOVER", total: 1, done: 0 });
  const running = rnd("READY_FOR_LEAD", { ai: ai(null, null, { runs: { read: null, check: null, plan: null, handover } }) });
  expect(handoverControls(running, ["qg.lead"])).toEqual({ generate: false, stop: true, offNotice: false });
  expect(handoverControls(running, ["qg.draft"]).stop).toBe(false);
});

test("a failed AI check says why and that nothing was decided; other runs say nothing", () => {
  const failed = (error: string | null) => checkFailure(run({ kind: "CHECK_CHANGES", status: "FAILED", total: 3, done: 1, error }));
  expect(failed("The AI's change check was not valid, so it was not used.")).toBe(
    "The AI check did not finish: The AI's change check was not valid, so it was not used. Nothing was decided.",
  );
  expect(failed(null)).toBe("The AI check did not finish: no reason given. Nothing was decided.");
  expect(failed("  \n ")).toBe("The AI check did not finish: no reason given. Nothing was decided.");
  const long = failed("x".repeat(500))!;
  expect(long).toMatch(/^The AI check did not finish: x{199}…\. Nothing was decided\.$/);
  for (const status of ["RUNNING", "DONE", "STOPPED"] as const) {
    expect(checkFailure(run({ kind: "CHECK_CHANGES", status }))).toBeNull();
  }
  expect(checkFailure(null)).toBeNull();
  expect(checkFailure(undefined)).toBeNull();
});

test("check again with AI: qg.draft or qg.lead, at Team Leader or QA/QC review, after a failed check, AI ready", () => {
  const change = { kind: "redline_verification" } as RoundDetail["checks"][number];
  const failedRun = run({ kind: "CHECK_CHANGES", status: "FAILED", total: 1, done: 0, error: "bad JSON" });
  const at = (status: RoundStatus, over: Partial<RoundAi> = {}, checks = [change]) =>
    rnd(status, { checks, ai: ai(null, failedRun, over) });
  for (const s of ["READY_FOR_LEAD", "READY_FOR_QA"] as const) {
    expect(canCheckAgain(at(s), ["qg.view", "qg.draft"])).toBe(true);
    expect(canCheckAgain(at(s), ["qg.view", "qg.lead"])).toBe(true);
    // Permissions, never roles: QA/QC, intake and view-only may not start it.
    for (const p of [["qg.view", "qg.signoff"], ["qg.view", "qg.intake"], ["qg.view"]]) expect(canCheckAgain(at(s), p)).toBe(false);
  }
  for (const s of ["IN_PROGRESS", "READY_TO_NOTIFY", "CLOSED"] as const) expect(canCheckAgain(at(s), ALL)).toBe(false);
  expect(canCheckAgain(at("READY_FOR_LEAD", { available: false, reason: "AI is not connected to this engine." }), ALL)).toBe(false);
  expect(canCheckAgain(at("READY_FOR_LEAD", {}, [{ kind: "schedule" } as RoundDetail["checks"][number]]), ALL)).toBe(false);
  for (const status of ["RUNNING", "DONE", "STOPPED"] as const) {
    const r = rnd("READY_FOR_LEAD", { checks: [change], ai: ai(null, { ...failedRun, status }) });
    expect(canCheckAgain(r, ALL)).toBe(false);
  }
  expect(canCheckAgain(rnd("READY_FOR_LEAD", { checks: [change], ai: ai(null, null) }), ALL)).toBe(false);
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

test("pages past the AI page limit are named so a person checks them", () => {
  expect(notReadText(run())).toBeNull();
  expect(notReadText(run({ not_read: [] }))).toBeNull();
  expect(notReadText(run({ kind: "CHECK_CHANGES", not_read: [{ file: "a.pdf", first: 1, last: 1 }] }))).toBeNull();
  expect(notReadText(run({ not_read: [{ file: "full_set.pdf", first: 13, last: 250 }, { file: "extra.pdf", first: 1, last: 1 }] })))
    .toBe("AI reads at most 12 pages a run and did not read full_set.pdf pages 13–250 and extra.pdf page 1. Check those sheets yourself.");
});
