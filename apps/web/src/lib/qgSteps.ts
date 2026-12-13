import type { QgNotification, RoundDetail, RoundStatus } from "@/lib/qgTypes";

export const STATUS_LABEL: Record<RoundStatus, string> = {
  INTAKE_REVIEW: "Intake review",
  AWAITING_CLIENT_APPROVAL: "Awaiting client",
  APPROVED_FOR_DRAFTING: "Approved for drafting",
  IN_PROGRESS: "Drafting",
  READY_FOR_LEAD: "Team Leader review",
  READY_FOR_QA: "QA/QC review",
  READY_TO_NOTIFY: "Ready to notify client",
  CLOSED: "Closed",
};

export const STAGES = [
  { key: "intake", label: "Markup intake" },
  { key: "client", label: "Client approval" },
  { key: "drafting", label: "Drafting" },
  { key: "check", label: "Quality check" },
  { key: "lead", label: "Team Leader" },
  { key: "qa", label: "QA/QC" },
  { key: "notify", label: "Client notified" },
] as const;

const STAGE_OF: Record<RoundStatus, number> = {
  INTAKE_REVIEW: 0,
  AWAITING_CLIENT_APPROVAL: 1,
  APPROVED_FOR_DRAFTING: 2,
  IN_PROGRESS: 2,
  READY_FOR_LEAD: 4,
  READY_FOR_QA: 5,
  READY_TO_NOTIFY: 6,
  CLOSED: 6,
};

/** Current stage (0..6). `readyToVerify`: drafting is finished and the quality check is the next action. */
export function stageIndex(status: RoundStatus, readyToVerify = false): number {
  return status === "IN_PROGRESS" && readyToVerify ? 3 : STAGE_OF[status];
}

export function stageState(status: RoundStatus, i: number, readyToVerify = false): "done" | "current" | "todo" {
  if (status === "CLOSED") return "done";
  const cur = stageIndex(status, readyToVerify);
  return i < cur ? "done" : i === cur ? "current" : "todo";
}

/** The tab a round opens on: where its current work is. A closed round opens on Sign-off (decisions and handover). */
export const OPENING_TAB: Record<RoundStatus, string> = {
  INTAKE_REVIEW: "register",
  AWAITING_CLIENT_APPROVAL: "messages",
  APPROVED_FOR_DRAFTING: "register",
  IN_PROGRESS: "register",
  READY_FOR_LEAD: "signoff",
  READY_FOR_QA: "signoff",
  READY_TO_NOTIFY: "messages",
  CLOSED: "signoff",
};

export type ApprovalAnswer = "approved" | "changes" | null;

/**
 * How the client answered an approval request through its link, or null while it waits (or for another message).
 * A new request is only possible after the client asked for changes, so an older request was answered with changes.
 */
export function approvalAnswer(
  n: QgNotification,
  r: Pick<RoundDetail, "status" | "client_decided_at" | "notifications">,
): ApprovalAnswer {
  if (n.kind !== "client_approval") return null;
  const newer = r.notifications.some((m) => m.kind === "client_approval" && m.created_at > n.created_at);
  if (newer) return "changes";
  if (!r.client_decided_at || r.client_decided_at < n.created_at) return null;
  return r.status === "INTAKE_REVIEW" ? "changes" : "approved";
}

/** A message still waiting to be sent: not recorded as sent, and not an approval request the client already answered. */
export const awaitingSend = (n: QgNotification, r: Pick<RoundDetail, "status" | "client_decided_at" | "notifications">): boolean =>
  n.status === "PREVIEW" && approvalAnswer(n, r) === null;

/** Lanes on the home board: the stages a round waits in (the quality check is an action, not a waiting place). */
export const LANES: { key: string; label: string; statuses: RoundStatus[] }[] = [
  { key: "intake", label: "Intake", statuses: ["INTAKE_REVIEW"] },
  { key: "client", label: "Client approval", statuses: ["AWAITING_CLIENT_APPROVAL"] },
  { key: "drafting", label: "Drafting", statuses: ["APPROVED_FOR_DRAFTING", "IN_PROGRESS"] },
  { key: "lead", label: "Team Leader", statuses: ["READY_FOR_LEAD"] },
  { key: "qa", label: "QA/QC", statuses: ["READY_FOR_QA"] },
  { key: "notify", label: "Ready to notify", statuses: ["READY_TO_NOTIFY"] },
];

export type QgAction = "scan" | "request-approval" | "start" | "verify" | "lead-decision" | "qa-decision" | "notify-client";

export type NextStep = { title: string; body: string; action?: QgAction; actionLabel?: string; waitingOn?: string };

type R = Pick<RoundDetail, "status" | "scanned_at" | "tasks" | "documents" | "checks" | "notifications" | "time_entries">;

export const roundLabel = (r: { job_ref: string; round_no: number }) => `${r.job_ref} · R${r.round_no}`;

export function readyToVerify(r: Pick<R, "status" | "tasks" | "documents" | "time_entries">): boolean {
  return (
    r.status === "IN_PROGRESS" &&
    r.tasks.length > 0 &&
    r.tasks.every((t) => t.done) &&
    r.documents.some((d) => d.kind === "REVISED" && !d.superseded) &&
    !r.time_entries.some((e) => !e.stopped_at)
  );
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

function gated(step: NextStep, allowed: boolean, waitingOn: string): NextStep {
  if (allowed) return step;
  return { title: step.title, body: step.body, waitingOn };
}

export function nextStep(r: R, perms: string[]): NextStep {
  const has = (p: string) => perms.includes(p);
  switch (r.status) {
    case "INTAKE_REVIEW":
      if (!r.scanned_at) {
        return gated({
          title: "Scan the client markups",
          body: "Read the redlines and comments in the uploaded markups into the change register.",
          action: "scan", actionLabel: "Scan markups",
        }, has("qg.intake"), "Intake");
      }
      if (r.tasks.length === 0) {
        return gated({
          title: "Add the requested changes",
          body: "The scan found no redlines. Add each change the client asked for to the register by hand.",
        }, has("qg.intake"), "Intake");
      }
      return gated({
        title: "Send the change list to the client",
        body: `Check every sheet against the ${plural(r.tasks.length, "change")} in the register, then ask the client to approve before drafting starts.`,
        action: "request-approval", actionLabel: "Request client approval",
      }, has("qg.intake"), "Intake");
    case "AWAITING_CLIENT_APPROVAL":
      return {
        title: "Change list is with the client",
        body: "The client has the change list and a secure approval link, valid for 14 days. Drafting opens when they approve.",
        waitingOn: "the client",
      };
    case "APPROVED_FOR_DRAFTING":
      return gated({
        title: "Start drafting",
        body: "The client approved the change list. Start drafting to open the timers and the change register.",
        action: "start", actionLabel: "Start drafting",
      }, has("qg.draft"), "the drafting team");
    case "IN_PROGRESS": {
      const done = r.tasks.filter((t) => t.done).length;
      if (done < r.tasks.length) {
        return gated({
          title: "Work through the change register",
          body: `${done} of ${plural(r.tasks.length, "change")} done. Time each change and tick it with a completion note.`,
        }, has("qg.draft"), "the drafting team");
      }
      if (!r.documents.some((d) => d.kind === "REVISED" && !d.superseded)) {
        return gated({
          title: "Upload the revised drawings",
          body: "Every change is ticked. Upload the revised set so the quality check can compare it with the markups.",
        }, has("qg.draft"), "the drafting team");
      }
      if (r.time_entries.some((e) => !e.stopped_at)) {
        return gated({
          title: "Stop the running timers",
          body: "A timer is still running on this round. Stop it before the quality check.",
        }, has("qg.draft"), "the drafting team");
      }
      return gated({
        title: "Run the quality check",
        body: "Check the revised set against the approved change list, the schedules and the client's approved rule pack.",
        action: "verify", actionLabel: "Run quality check",
      }, has("qg.draft"), "the drafting team");
    }
    case "READY_FOR_LEAD": {
      const fails = r.checks.filter((c) => c.result === "FAIL").length;
      const reviews = r.checks.filter((c) => c.result === "REVIEW").length;
      return gated({
        title: "Team Leader review",
        body: `${fails} FAIL and ${plural(reviews, "REVIEW check")} on record. Approve for QA/QC, or return the round to drafting.`,
        action: "lead-decision", actionLabel: "Review and decide",
      }, has("qg.lead"), "the Team Leader");
    }
    case "READY_FOR_QA":
      return gated({
        title: "QA/QC sign-off",
        body: "Record evidence for every REVIEW check, then approve or return to drafting. QA/QC must be someone other than the Team Leader.",
        action: "qa-decision", actionLabel: "Open QA/QC sign-off",
      }, has("qg.signoff"), "QA/QC");
    case "READY_TO_NOTIFY":
      if (!r.notifications.some((n) => n.kind === "client_completion")) {
        return gated({
          title: "Notify the client",
          body: "Team Leader and QA/QC have signed off. Prepare the completion message for the client.",
          action: "notify-client", actionLabel: "Prepare completion message",
        }, has("qg.signoff") || has("qg.lead"), "QA/QC or the Team Leader");
      }
      return gated({
        title: "Send the completion message",
        body: "Send the prepared message from your mailbox, then record it as sent to close the round.",
      }, has("qg.signoff") || has("qg.lead"), "QA/QC or the Team Leader");
    case "CLOSED":
      return {
        title: "Round closed",
        body: "The client has been notified. The completion report is the record of this round.",
      };
  }
}
