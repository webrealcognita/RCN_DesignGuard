import { expect, test } from "vitest";
import { ROUND_STATUSES, type RoundDetail } from "@/lib/qgTypes";
import { approvalAnswer, awaitingSend, nextStep, OPENING_TAB, roundLabel, STAGES, stageIndex, STATUS_LABEL, stageState } from "@/lib/qgSteps";
import type { QgNotification } from "@/lib/qgTypes";

const ALL = ["qg.view", "qg.intake", "qg.draft", "qg.lead", "qg.signoff"];

function round(over: Partial<RoundDetail> = {}): RoundDetail {
  return {
    id: "a".repeat(32), job_ref: "A1-0001-26", round_no: 1, client: "C", job_name: "J", region: "VIC",
    status: "INTAKE_REVIEW", due_date: null, task_count: 0, done_count: 0, created_at: "", updated_at: "",
    client_email: "c@x.com", rdms_job_id: null, ai_consent_scope: "NONE",
    ai: { available: false, provider: null, model: null, location: null, reason: null, runs: { read: null, check: null, plan: null, handover: null }, suggestions: [], notes: { plan: null, handover: null } }, scan_mode: "RULES_ONLY", scanned_at: null,
    reconciled: false, client_decided_at: null, client_comment: null, follows_missed: false, documents: [], tasks: [], checks: [], notifications: [], time_entries: [], events: [],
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

const note = (kind: QgNotification["kind"], created_at: string, status: QgNotification["status"] = "PREVIEW"): QgNotification => ({
  id: created_at, kind, recipient: "c@x.com", subject: "s", body: "b", status, sent_note: null, sent_by: null, sent_at: null, created_at,
});

test("a round opens where its work is; a closed round on Sign-off", () => {
  for (const s of ROUND_STATUSES) expect(OPENING_TAB[s]).toBeTruthy();
  expect(OPENING_TAB.CLOSED).toBe("signoff");
  expect(OPENING_TAB.READY_FOR_QA).toBe("signoff");
  expect(OPENING_TAB.INTAKE_REVIEW).toBe("register");
});

test("an approval request the client answered through the link is not 'not sent'", () => {
  const req = note("client_approval", "2026-12-12T10:00:00Z");
  const waiting = round({ status: "AWAITING_CLIENT_APPROVAL", notifications: [req] });
  expect(approvalAnswer(req, waiting)).toBeNull();
  expect(awaitingSend(req, waiting)).toBe(true);

  const approved = round({ status: "IN_PROGRESS", client_decided_at: "2026-12-12T11:00:00Z", notifications: [req] });
  expect(approvalAnswer(req, approved)).toBe("approved");
  expect(awaitingSend(req, approved)).toBe(false);

  const changes = round({ status: "INTAKE_REVIEW", client_decided_at: "2026-12-12T11:00:00Z", notifications: [req] });
  expect(approvalAnswer(req, changes)).toBe("changes");

  // A second request after the client asked for changes: the first was answered, the second waits.
  const req2 = note("client_approval", "2026-12-12T12:00:00Z");
  const again = round({ status: "AWAITING_CLIENT_APPROVAL", client_decided_at: null, notifications: [req2, req] });
  expect(approvalAnswer(req, again)).toBe("changes");
  expect(approvalAnswer(req2, again)).toBeNull();

  // The completion message and recorded messages follow their own status.
  const done = note("client_completion", "2026-12-13T10:00:00Z");
  const notify = round({ status: "READY_TO_NOTIFY", client_decided_at: "2026-12-12T11:00:00Z", notifications: [done, req] });
  expect(approvalAnswer(done, notify)).toBeNull();
  expect(awaitingSend(done, notify)).toBe(true);
  expect(awaitingSend(note("client_approval", "2026-12-12T10:00:00Z", "SENT"), waiting)).toBe(false);
});
