import type { RoundStatus } from "@/lib/qgTypes";

/** Colour (CSS variable) of a round's stage: who holds it. */
export const STATUS_COLOR: Record<RoundStatus, string> = {
  INTAKE_REVIEW: "var(--muted)",
  AWAITING_CLIENT_APPROVAL: "var(--verify)",
  APPROVED_FOR_DRAFTING: "var(--link)",
  IN_PROGRESS: "var(--link)",
  READY_FOR_LEAD: "var(--review)",
  READY_FOR_QA: "var(--review)",
  READY_TO_NOTIFY: "var(--pass)",
  CLOSED: "var(--pass)",
};

/** "just now", "12 min ago", "3 h ago", "2 days ago", then the date. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d < 14) return `${d} day${d === 1 ? "" : "s"} ago`;
  return formatDate(iso.slice(0, 10));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** YYYY-MM-DD → "12 Dec 2026". */
export function formatDate(d: string | null | undefined): string {
  if (!d || !/^\d{4}-\d{2}-\d{2}/.test(d)) return "—";
  const [y, m, day] = d.slice(0, 10).split("-").map(Number);
  return `${day} ${MONTHS[m - 1]} ${y}`;
}

/** Due date against today (local YYYY-MM-DD): overdue, due within 2 days, or fine. */
export function dueState(due: string | null, today: string): "overdue" | "soon" | "ok" | "none" {
  if (!due) return "none";
  if (due < today) return "overdue";
  const days = (Date.parse(due) - Date.parse(today)) / 86_400_000;
  return days <= 2 ? "soon" : "ok";
}

export const todayIso = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** Minutes as hours with one decimal ("0.0 h" … "12.5 h"). */
export const hours = (minutes: number) => `${(minutes / 60).toFixed(1)} h`;

/** Elapsed time since `iso` as h:mm:ss (live timers). */
export function elapsed(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - Date.parse(iso)) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Engine event kinds as short sentences for the activity timeline. */
const EVENT_TEXT: Record<string, string> = {
  round_created: "opened the markup round",
  scanned: "scanned the markups",
  task_added: "added a change",
  task_updated: "edited a change",
  task_removed: "removed a change",
  task_done: "ticked a change as done",
  task_reopened: "reopened a change",
  approval_requested: "sent the change list to the client",
  client_approved: "Client approved the change list",
  client_changes_requested: "Client asked for changes to the list",
  drafting_started: "started drafting",
  clock_started: "started a timer",
  clock_stopped: "stopped a timer",
  revisions_uploaded: "uploaded revised drawings",
  verified: "ran the quality check",
  lead_approved: "approved as Team Leader",
  lead_returned: "returned the round to drafting",
  qa_approved: "signed off QA/QC",
  qa_returned: "returned the round from QA/QC",
  client_notification_prepared: "prepared the completion message",
  notification_sent: "recorded a client message as sent",
  round_closed: "closed the round",
  rdms_exported: "exported time to RDMS",
  rdms_sent: "sent time entries to RDMS",
  ai_plan_ready: "AI task plan ready (advisory)",
  ai_handover_ready: "AI Team Leader handover ready (advisory)",
  kb_draft_added: "added a draft to the knowledge base",
};

export function eventText(kind: string): string {
  return EVENT_TEXT[kind] ?? kind.replace(/_/g, " ");
}

export const rdmsModeLabel = (mode: "webhook" | "csv"): string => (mode === "webhook" ? "Webhook" : "CSV export");

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What an RDMS retry did, from the engine's `{sent, failed}`. */
export function retryMessage(sent: number, failed: number): string {
  if (sent === 0 && failed === 0) return "Nothing was waiting to send.";
  const parts: string[] = [];
  if (sent > 0) parts.push(`Sent ${count(sent, "time entry", "time entries")} to RDMS.`);
  if (failed > 0) parts.push(`RDMS did not accept ${count(failed, "entry", "entries")}. Unsent entries stay queued; try again later.`);
  return parts.join(" ");
}
