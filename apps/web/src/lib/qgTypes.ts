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
  kind: "READ_REDLINES" | "CHECK_CHANGES" | "PLAN" | "HANDOVER";
  status: "RUNNING" | "DONE" | "FAILED" | "STOPPED";
  total: number;
  done: number;
  provider: string | null;
  model: string | null;
  error: string | null;
  started_by: string;
  started_at: string;
  finished_at: string | null;
  /** READ_REDLINES only: markup pages past the run's page limit, one range per file. */
  not_read?: { file: string; first: number; last: number }[];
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

export type PlanRisk = "LOW" | "MEDIUM" | "HIGH";

/** One change in the AI task plan; `seq` and `description` are a snapshot from when the AI read the list. */
export type PlanTask = {
  task_id: string;
  seq: number;
  description: string;
  discipline: string;
  action: string;
  acceptance: string;
  /** task_ids of other changes in this plan. */
  dependencies: string[];
  clarification: string;
  risk: PlanRisk;
};
export type PlanPayload = { tasks: PlanTask[]; scope_questions: string[] };

/** One line per open check; `check_ref` is C1..Cn in the report's order (FAIL, REVIEW, PASS, each by seq). */
export type HandoverRisk = { check_ref: string; title: string; result: CheckResult; action: string };
export type HandoverPayload = { summary: string; risks: HandoverRisk[]; handover: string[] };

/** A reviewed knowledge entry (as it was) that reached the AI. */
export type KnowledgeRef = { id: string; version: number; title: string };

/** An advisory AI note. STALE: its inputs changed after it was made (it may be saved STALE straight away). */
export type AiNote<P> = {
  status: "READY" | "STALE";
  payload: P;
  provider: string | null;
  model: string | null;
  prompt_version: string | null;
  created_at: string;
  created_by_name: string | null;
  /** Plan: the entries sent with it. Handover: the entries sent with the AI check opinions it read. */
  knowledge: KnowledgeRef[];
};

export type RoundAi = {
  available: boolean;
  provider: string | null;
  model: string | null;
  location: "LOCAL" | "EXTERNAL" | null;
  reason: string | null;
  /** The latest run of each kind. */
  runs: { read: AiRun | null; check: AiRun | null; plan: AiRun | null; handover: AiRun | null };
  suggestions: AiSuggestion[];
  notes: { plan: AiNote<PlanPayload> | null; handover: AiNote<HandoverPayload> | null };
};

/** `GET rdms/status`: where stopped timers go, and the queue. `failing` = queued entries already tried and refused. */
export type RdmsStatus = { mode: "webhook" | "csv"; pending: number; failing: number };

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
  /** When the round closed (drawings issued to the client); null while open. */
  closed_at?: string | null;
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
  /** Done with an AI instruction: true when it needed rewriting; null without one (or while not done). */
  ai_rewrite: boolean | null;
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
  /** Reviewed knowledge sent with the AI check; null when none was. */
  ai_knowledge: KnowledgeRef[] | null;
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
  /** When the client answered the latest approval request through its link; null until then (reset by a new request). */
  client_decided_at: string | null;
  /** The client's comment on their last decision (changes requested, or a note with the approval). */
  client_comment: string | null;
  /** Opened to follow up changes the client says we missed (pilot measure "Rework after issue"). */
  follows_missed: boolean;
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

/** AI accuracy check on the synthetic test set (engine `accuracy/runs`). Rates are 0..1, null when nothing to measure. */
export type AccuracyTotals = {
  redlines: number;
  captured: number;
  flagged: number;
  silent_misses: number;
  /** Captured, or flagged when the redline is unclear, conflicting or illegible. */
  handled: number;
  capture_rate: number | null;
  changes: number;
  /** Changes missed or drawn wrong in the revision, that the AI check should not PASS. */
  to_catch: number;
  caught: number;
  false_passes: number;
  false_alarms: number;
  unsure: number;
  confirmed: number;
  catch_rate: number | null;
  errors: number;
  steps: number;
  read_seconds: number | null;
  check_seconds: number | null;
  wall_seconds: number;
  complete: boolean;
  gate_met: boolean;
};

export type AccuracyStatus = "RUNNING" | "DONE" | "FAILED" | "STOPPED";
export type RedlineKind = "clear" | "unclear" | "conflict" | "illegible";
export type RedlineOutcome = "captured" | "flagged" | "silent_miss" | "error";
export type ChangeVerdict = "confirmed" | "caught" | "false_pass" | "false_alarm" | "unsure" | "error";

export type AccuracyRedline = {
  id: string;
  page: number;
  kind: RedlineKind;
  description: string;
  keywords: string[];
  outcome: RedlineOutcome;
  /** The AI item that captured or flagged it. */
  found_as: string | null;
};

export type AccuracyFound = {
  page: number;
  description: string;
  evidence: string;
  location: string;
  confidence: number | null;
  role: "captured" | "flag" | "other";
};

export type AccuracyChange = {
  redline_id: string;
  description: string;
  page: number;
  revised: "done" | "missed" | "wrong";
  ai_result: "PASS" | "FAIL" | "REVIEW" | null;
  verdict: ChangeVerdict;
  explanation: string;
};

export type AccuracyCase = {
  id: string;
  title: string;
  redlines: AccuracyRedline[];
  found: AccuracyFound[];
  changes: AccuracyChange[];
  errors: string[];
  seconds: number;
};

export type AccuracyRun = {
  id: string;
  label: string;
  status: AccuracyStatus;
  total: number;
  done: number;
  provider: string | null;
  model: string | null;
  error: string | null;
  started_by: string;
  started_at: string;
  ended_at: string | null;
  totals: AccuracyTotals;
  /** Only on a single run. */
  cases?: AccuracyCase[];
};

/** Intelligence knowledge base (engine `kb`). */
export const KB_KINDS = ["CLIENT_STANDARD", "REGIONAL_REQUIREMENT", "INTERNAL_PROCEDURE", "HISTORICAL_ERROR"] as const;
export type KbKind = (typeof KB_KINDS)[number];
/** OVERDUE: reviewed, but past its review date (treated as a draft: not sent to the AI). */
export const KB_STATES = ["DRAFT", "REVIEWED", "OVERDUE", "RETIRED"] as const;
export type KbState = (typeof KB_STATES)[number];

export type KbEntry = {
  id: string;
  kind: KbKind;
  /** null: every client. */
  client: string | null;
  /** null: every region. */
  region: string | null;
  title: string;
  body: string;
  source: string;
  owner: string | null;
  version: number;
  review_due: string;
  status: "DRAFT" | "REVIEWED" | "RETIRED";
  state: KbState;
  created_by: string;
  created_at: string;
  last_edited_by: string;
  last_edited_by_id: string | null;
  updated_at: string;
  reviewed_by: string | null;
  reviewed_on: string | null;
  retired_by: string | null;
  retired_at: string | null;
};

export type KbFields = Pick<KbEntry, "kind" | "client" | "region" | "title" | "body" | "source" | "owner" | "review_due">;

export type KbHistoryItem = {
  version: number;
  action: "created" | "edited" | "reviewed" | "retired";
  status: KbEntry["status"];
  changed: (keyof KbFields)[];
  snapshot: KbFields;
  by: string;
  at: string;
};

/** An installed rule pack file (read-only). `client`/`region` are the file name's slugs. */
export type RulePack = {
  file: string;
  client: string | null;
  region: string | null;
  version: string | null;
  approved: boolean;
  /** An `.example.json` file: never used. */
  example: boolean;
};

/** Pilot success measures (`GET /api/measures`). */
export type MeasureStatus = "MET" | "NOT_MET" | "TO_AGREE" | "NO_DATA";
export type MeasureSource = "synthetic test set" | "pilot rounds";

export type PilotMeasure = {
  key: string;
  title: string;
  source: MeasureSource;
  unit: "count" | "rate" | "days";
  better: "higher" | "lower";
  /** How it is worked out, in one sentence. */
  how: string;
  /** A count, a rate (0..1, can pass 1 for rework) or days; null when there is no data. */
  value: number | null;
  n: number | null;
  of: number | null;
  /** "9 of 13 scored redlines"; null when there is nothing to show. */
  detail: string | null;
  target: string;
  target_set_by: string | null;
  target_set_on: string | null;
  status: MeasureStatus;
};

export type PilotMeasures = {
  days: number | null;
  client: string | null;
  since: string | null;
  clients: string[];
  /** The latest finished accuracy run the synthetic figures come from. */
  accuracy_run: { id: string; ended_at: string; provider: string | null; model: string | null; gate_met: boolean } | null;
  measures: PilotMeasure[];
};
