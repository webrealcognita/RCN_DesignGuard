import { expect, test } from "vitest";
import { ROUND_STATUSES, type RoundDetail } from "@/lib/qgTypes";
import { nextStep, roundLabel, STAGES, stageIndex, STATUS_LABEL, stageState } from "@/lib/qgSteps";

const ALL = ["qg.view", "qg.intake", "qg.draft", "qg.lead", "qg.signoff"];

function round(over: Partial<RoundDetail> = {}): RoundDetail {
  return {
    id: "a".repeat(32), job_ref: "A1-0001-26", round_no: 1, client: "C", job_name: "J", region: "VIC",
    status: "INTAKE_REVIEW", due_date: null, task_count: 0, done_count: 0, created_at: "", updated_at: "",
    client_email: "c@x.com", rdms_job_id: null, ai_consent_scope: "NONE",
    ai: { available: false, provider: null, model: null, location: null, reason: null, runs: { read: null, check: null, plan: null, handover: null }, suggestions: [], notes: { plan: null, handover: null } }, scan_mode: "RULES_ONLY", scanned_at: null,
    reconciled: false, client_comment: null, follows_missed: false, documents: [], tasks: [], checks: [], notifications: [], time_entries: [], events: [],
    lead: null, qa: null, checklist: [], ...over,
  };
}

const task = (done: boolean) => ({
  id: "t", seq: 1, source: "scan" as const, source_file: "a.pdf", page: 1, description: "d", evidence: "e",
  confidence: 0.9, done, done_note: null, done_by: null, done_at: null, ai_rewrite: null, running: false,
});

test("every status has a label and a stage", () => {
  for (const s of ROUND_STATUSES) {
    expect(STATUS_LABEL[s]).toBeTruthy();
    const i = stageIndex(s);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(i).toBeLessThan(STAGES.length);
  }
  expect(STAGES).toHaveLength(7);
});

test("drafting statuses share the drafting stage; ready-to-verify moves to the quality check", () => {
  expect(stageIndex("APPROVED_FOR_DRAFTING")).toBe(2);
  expect(stageIndex("IN_PROGRESS")).toBe(2);
  expect(stageIndex("IN_PROGRESS", true)).toBe(3);
  expect(stageIndex("READY_FOR_LEAD")).toBe(4);
  expect(stageIndex("CLOSED")).toBe(6);
});

test("stage state: done before the current stage, all done when closed", () => {
  expect(stageState("READY_FOR_QA", 4)).toBe("done");
  expect(stageState("READY_FOR_QA", 5)).toBe("current");
  expect(stageState("READY_FOR_QA", 6)).toBe("todo");
  expect(stageState("CLOSED", 6)).toBe("done");
});

test("intake: scan first, then the client request", () => {
  expect(nextStep(round(), ALL).action).toBe("scan");
  const scanned = round({ scanned_at: "2026-12-12T00:00:00Z", tasks: [task(false)] });
  expect(nextStep(scanned, ALL).action).toBe("request-approval");
  expect(nextStep(round({ scanned_at: "x" }), ALL).action).toBeUndefined();
});

test("no permission: no action, and the step names who acts next", () => {
  const s = nextStep(round(), ["qg.view", "qg.draft"]);
  expect(s.action).toBeUndefined();
  expect(s.waitingOn).toBe("Intake");
});

test("drafting: ticks, revisions, then the quality check", () => {
  const base = { status: "IN_PROGRESS" as const };
  expect(nextStep(round({ ...base, tasks: [task(false)] }), ALL).action).toBeUndefined();
  expect(nextStep(round({ ...base, tasks: [task(true)] }), ALL).title).toMatch(/revised/i);
  const doc = { id: "d", kind: "REVISED" as const, filename: "r.pdf", sha256: "x", size: 1, pages: 1, superseded: false, uploaded_by: "u", uploaded_at: "" };
  expect(nextStep(round({ ...base, tasks: [task(true)], documents: [doc] }), ALL).action).toBe("verify");
});

test("sign-off steps go to their own permission", () => {
  expect(nextStep(round({ status: "READY_FOR_LEAD" }), ALL).action).toBe("lead-decision");
  expect(nextStep(round({ status: "READY_FOR_QA" }), ALL).action).toBe("qa-decision");
  expect(nextStep(round({ status: "READY_FOR_QA" }), ["qg.view", "qg.lead"]).waitingOn).toBe("QA/QC");
  expect(nextStep(round({ status: "READY_TO_NOTIFY" }), ALL).action).toBe("notify-client");
});

test("round label", () => {
  expect(roundLabel({ job_ref: "A1-0001-26", round_no: 2 })).toBe("A1-0001-26 · R2");
});
