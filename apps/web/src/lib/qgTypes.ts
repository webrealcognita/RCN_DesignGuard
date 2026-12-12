/** Quality Gate engine shapes (services/quality_gate). Timestamps are ISO-8601 strings, dates YYYY-MM-DD. */
export const ROUND_STATUSES = [
  "INTAKE_REVIEW",
  "AWAITING_CLIENT_APPROVAL",
  "APPROVED_FOR_DRAFTING",
  "IN_PROGRESS",
  "READY_FOR_LEAD",
  "READY_FOR_QA",
  "READY_TO_NOTIFY",
  "CLOSED",
] as const;
export type RoundStatus = (typeof ROUND_STATUSES)[number];
export type CheckResult = "PASS" | "FAIL" | "REVIEW";
export type AiOpinionResult = "PASS" | "FAIL" | "REVIEW" | "SKIPPED";
export type ConsentScope = "NONE" | "LOCAL" | "EXTERNAL";

/** `GET ai/status` (gateway status as the engine relays it). */
export type AiStatus = {
  configured?: boolean;
  provider?: string;
  model?: string;
  location?: "LOCAL" | "EXTERNAL";
  ready: boolean;
  reason?: string | null;
  month_spend_usd?: number;
  cap_usd?: number | null;
};

export type AiRun = {
  id: string;
  kind: "READ_REDLINES" | "CHECK_CHANGES";
  status: "RUNNING" | "DONE" | "FAILED" | "STOPPED";
  total: number;
  done: number;
  provider: string | null;
  model: string | null;
  error: string | null;
  started_by: string;
  started_at: string;
  finished_at: string | null;
};

export type AiSuggestion = {
  id: string;
  source_file: string;
  page: number;
  description: string;
  evidence: string;
  location: string | null;
  confidence: number | null;
  status: "PENDING" | "ADDED" | "DISMISSED" | "CLOSED";
  decided_by: string | null;
  decided_at: string | null;
  task_id: string | null;
};

export type RoundAi = {
  available: boolean;
  provider: string | null;
  model: string | null;
  location: "LOCAL" | "EXTERNAL" | null;
  reason: string | null;
  runs: { read: AiRun | null; check: AiRun | null };
  suggestions: AiSuggestion[];
};

export type RoundSummary = {
  id: string;
  job_ref: string;
  round_no: number;
  client: string;
  job_name: string;
  region: string;
  status: RoundStatus;
  due_date: string | null;
  task_count: number;
  done_count: number;
  created_at: string;
  updated_at: string;
};

export type QgTask = {
  id: string;
  seq: number;
  source: "scan" | "manual" | "ai";
  source_file: string;
  page: number;
  description: string;
  evidence: string;
  confidence: number | null;
  done: boolean;
  done_note: string | null;
  done_by: string | null;
  done_at: string | null;
  running: boolean;
};

export type QgCheck = {
  id: string;
  task_id: string | null;
  kind: string;
  result: CheckResult;
  title: string;
  explanation: string;
  qa_evidence: string | null;
  qa_by: string | null;
  qa_at: string | null;
  ai_result: AiOpinionResult | null;
  ai_explanation: string | null;
  /** Evidence lines joined with newlines. */
  ai_evidence: string | null;
  ai_model: string | null;
  ai_compared: string | null;
  ai_at: string | null;
};

export type QgDocument = {
  id: string;
  kind: "ORIGINAL" | "REVISED";
  filename: string;
  sha256: string;
  size: number;
  pages: number | null;
  superseded: boolean;
  uploaded_by: string;
  uploaded_at: string;
};

export type QgNotification = {
  id: string;
  kind: "client_approval" | "client_completion";
  recipient: string;
  subject: string;
  body: string;
  status: "PREVIEW" | "SENT";
  sent_note: string | null;
  sent_by: string | null;
  sent_at: string | null;
  created_at: string;
};

export type QgTimeEntry = {
  id: string;
  task_id: string;
  user_id: string | null;
  user_name: string;
  started_at: string;
  stopped_at: string | null;
  minutes: number | null;
};

export type QgEvent = {
  id: number;
  ts: string;
  actor_name: string;
  kind: string;
  detail: Record<string, unknown>;
};

export type ChecklistItem = { key: string; label: string; done: boolean };
export type SignOff = { by: string; by_id: string | null; at: string; note: string | null } | null;

export type RoundDetail = RoundSummary & {
  client_email: string;
  rdms_job_id: string | null;
  ai_consent_scope: ConsentScope;
  ai: RoundAi;
  scan_mode: string;
  scanned_at: string | null;
  reconciled: boolean;
  /** The client's comment on their last decision (changes requested, or a note with the approval). */
  client_comment: string | null;
  documents: QgDocument[];
  tasks: QgTask[];
  checks: QgCheck[];
  notifications: QgNotification[];
  time_entries: QgTimeEntry[];
  events: QgEvent[];
  lead: SignOff;
  qa: SignOff;
  checklist: ChecklistItem[];
  /** Only in the response to request-approval; never stored in plain text. */
  approval_link?: string;
};

export type QgMetrics = {
  active: number;
  awaiting_client: number;
  drafting: number;
  awaiting_signoff: number;
  closed_30d: number;
  minutes_captured: number;
  by_status: Partial<Record<RoundStatus, number>>;
};

export type ClientTask = { seq: number; page: number; source_file: string; description: string };
export type ClientView = {
  job_ref: string;
  round_no: number;
  client: string;
  job_name: string;
  region: string;
  due_date: string | null;
  /** When the approval link stops working (ISO timestamp). */
  expires_at?: string | null;
  tasks: ClientTask[];
  state: "open";
};
