/** DesignGuard engine shapes, client-safe (no server imports). Mirrors services/designguard/app/main.py. */

export type Outcome = "ACTION_REQUIRED" | "REVIEW_REQUIRED" | "NO_BREACHES";
export type Status = "FAIL" | "REVIEW" | "VERIFY" | "PASS";

/** Never "compliant": the best outcome is "No breaches found". */
export const OUTCOME_LABEL: Record<Outcome, string> = {
  ACTION_REQUIRED: "Action required",
  REVIEW_REQUIRED: "Review required",
  NO_BREACHES: "No breaches found",
};

export const ACTION_STAGES = ["Open", "In progress", "Re-check", "Sign-off", "Closed"] as const;
export type ActionStage = (typeof ACTION_STAGES)[number];

export type DgLibrary = { id: string; name: string; status: string; rule_count: number };

/** GET /api/meta. `libraries` is the rules catalogue keyed by layer (national, state, councils, estates, clients). */
export type DgMeta = {
  version: string;
  /** Code → name, e.g. VIC → Victoria (config.STATES). */
  states: Record<string, string>;
  zones: string[];
  /** Code → description, e.g. BMO → Bushfire Management Overlay (config.OVERLAYS). */
  overlays: Record<string, string>;
  libraries: {
    states_configured?: string[];
    councils?: Record<string, DgLibrary[]>;
    estates?: Record<string, DgLibrary[]>;
    clients?: DgLibrary[] | Record<string, DgLibrary[]>;
  } & Record<string, unknown>;
  measures: Record<string, { label: string; unit: string }>;
  derived: Record<string, { label: string; unit: string }>;
  /** Compliance database lists (engine app/main.py `/api/meta`). */
  building_classes: string[];
  building_types: string[];
  rule_types: string[];
  severities: string[];
  applies_keys: string[];
  value_by_keys: string[];
  source_jurisdictions: string[];
  source_statuses: string[];
  /** Libraries a new rule may be added to. */
  rule_libraries: { id: string; name: string; layer: string; status: string }[];
};

export type SourceStatus = "current" | "superseded";

/** The register entry joined onto a rule. */
export type DgSourceRef = {
  id: string; title: string; issuer: string; edition: string; status: SourceStatus; superseded_by: string | null; url: string | null;
};

/** GET /api/sources (engine app/sources.py). Dates are ISO strings. */
export type DgSource = DgSourceRef & {
  jurisdiction: string;
  published_on: string | null;
  in_force_from: string | null;
  notes: string;
  checked_on: string | null;
  checked_by: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
  updated_by: string;
  /** Source watch (official page check): flags only, never edits the source or its rules. */
  watch_status?: "ok" | "changed" | "error" | "skipped" | null;
  watch_note?: string | null;
  watch_checked_at?: string | null;
  watch_changed_at?: string | null;
  /** Rules that cite this source (list endpoint only). */
  rule_count?: number;
};

/** GET /api/source-watch */
export type DgSourceWatch = {
  enabled: boolean;
  interval_hours: number;
  hosts: string[];
  running: boolean;
  last_run_at: string | null;
  last_summary: Record<string, number | string> | null;
};

export type DgEvidence = {
  source: string;
  text?: string;
  page?: number;
  value?: number;
  [k: string]: unknown;
};

export type DgFile = {
  id: string;
  name: string;
  key: string;
  type: string;
  pages: number;
  measures: Record<string, DgEvidence[]>;
  warnings: string[];
  uploaded: string;
};

export type DgFinding = {
  fid: string;
  rule_id: string;
  id: string;
  title: string;
  layer: string | null;
  library: string | null;
  library_status: string | null;
  clause: string | null;
  severity: string;
  validated: boolean;
  measure: string | null;
  type: string;
  status: Status;
  requirement: string;
  actual: string;
  evidence: DgEvidence[];
  location: string;
  explanation: string;
  corrective_action: string;
};

/** One entry of `results.measures` (base or derived). */
export type DgMeasurement = {
  label: string;
  unit: string;
  value: number | null;
  source: "manual" | "drawing" | "derived" | null;
  reason?: "missing" | "conflict";
  conflict?: boolean;
  discrepancy?: boolean;
  derived: boolean;
};

export type DgResults = {
  assessed_at: string;
  outcome: Outcome;
  outcome_text: string;
  summary: Record<Status, number>;
  rules_applied: number;
  rules_validated: number;
  rules_draft: number;
  not_applicable: { rule_id: string; title: string; layer: string | null }[];
  /** Published compliance guides the check used (absent on results saved before guide editions). */
  guides?: DgGuideApplied[];
  /** GET /api/projects/{pid} only: guides republished since this check (new edition or decisions); run the check again. */
  guides_outdated?: { name: string; checked_edition: number | null; current_edition: number; current_published_on: string | null }[];
  findings: DgFinding[];
  measures: Record<string, DgMeasurement>;
};

export type DgGuideApplied = {
  name: string;
  layer: string | null;
  guide_id: string | null;
  edition: number;
  published_on: string | null;
  published_by: string | null;
};

/** A reviewer's ready-for-issue sign-off of one revision's check (engine app/issue.py). */
export type DgIssued = {
  revision: string;
  assessed_at: string;
  by: string;
  at: string;
  note: string | null;
  outcome_text: string;
};

/** GET /api/projects/{pid}/issue */
export type DgIssueStatus = {
  revision: string;
  ready: boolean;
  blockers: string[];
  issued: DgIssued | null;
};

/** One entry of GET /api/projects/{pid}/measurements (engine.resolve). */
export type DgResolvedMeasure = {
  key: string;
  label: string;
  unit: string;
  derived: boolean;
  value: number | null;
  source: "manual" | "drawing" | "derived" | null;
  evidence: DgEvidence[];
  drawing_value?: number | null;
  drawing_values?: DgEvidence[];
  manual_value?: number | null;
  conflict?: boolean;
  discrepancy?: boolean;
  reason?: "missing" | "conflict";
  inputs?: string[];
  missing_inputs?: string[];
};

export type DgAction = {
  id: string;
  fid: string;
  rule_id: string;
  title: string;
  finding_status: Status;
  clause: string | null;
  location: string | null;
  action: string | null;
  status: ActionStage;
  owner: string;
  due: string;
  note: string;
  signed_off_by: string;
  created: string;
  /** Present on GET /api/actions (all projects). */
  project_id?: string;
  project?: string;
};

export type DgDetails = {
  council: string;
  estate: string;
  client: string;
  /** "Other": a council, estate or client typed by name, with no rule library yet. Optional on older projects. */
  council_other?: string;
  estate_other?: string;
  client_other?: string;
  zone: string;
  overlays: string[];
  density_code: string;
  drafter: string;
  revision: string;
  /** NCC class ("1a", "2", ...) or empty when unknown. */
  building_class: string;
  /** "single-dwelling", "small-second-dwelling", "two-or-more-dwellings", "other" or empty. */
  building_type: string;
};

/** A closed revision kept on the project (engine app/revisions.py). */
export type DgRevision = {
  label: string;
  started_at: string;
  closed_at: string;
  closed_by: string;
  note: string | null;
  files: DgFile[];
  manual: Record<string, number>;
  results: DgResults | null;
};

export type DgProject = DgDetails & {
  /** Earlier revisions, oldest first; `revision` (in DgDetails) is the current label. */
  revisions?: DgRevision[];
  id: string;
  job_ref: string;
  created: string;
  name: string;
  state: string;
  suburb: string;
  address: string;
  lot: string;
  files: DgFile[];
  manual: Record<string, number>;
  results: DgResults | null;
  actions: DgAction[];
};

/** GET /api/projects (list row). */
export type DgProjectRow = {
  id: string;
  name: string;
  state: string | null;
  created: string | null;
  outcome: Outcome | null;
  address: string | null;
  suburb: string | null;
  revision: string | null;
  summary: Record<Status, number> | null;
  job_ref: string | null;
  /** Added after the first release; older engines omit it, so fall back to `created`. */
  assessed_at?: string | null;
};

/** GET /api/projects/{pid}/rules */
export type DgRuleRow = {
  id: string;
  title: string;
  layer: string | null;
  library: string;
  validated: boolean;
  clause: string | null;
  applies: boolean;
};

/** GET /api/rules */
export type DgLibraryRule = {
  id: string;
  library_id: string;
  /** Effective version number from the rule versions store; null when the file rule applies. */
  rule_version: number | null;
  /** Number of an open draft or reviewed version, if any. */
  open_version: number | null;
  title: string;
  layer: string | null;
  library: string;
  library_status: string | null;
  library_version: string | number | null;
  validated: boolean;
  validated_by: string | null;
  validated_on: string | null;
  clause: string | null;
  /** Free-text citation. The register entry is `source_ref`. */
  source: string | null;
  type: string;
  source_id: string | null;
  source_ref: DgSourceRef | null;
  edition: string | null;
  last_verified_on: string | null;
  last_verified_by: string | null;
  stale: boolean;
  stale_reason: string | null;
  archived: boolean | null;
  db_only: boolean;
  value: number | null;
  value_by: { key: string; values: Record<string, number> } | null;
  value_table?: DgValueTable | null;
  applies_when: Record<string, string[]> | null;
};

/** GET /api/activity */
export type DgActivity = {
  ts: string;
  actor: string;
  actor_id: string | null;
  kind: string;
  text: string;
  project_id: string | null;
  project: string | null;
  job_ref: string | null;
  [k: string]: unknown;
};

export type GuideCellStatus = "match" | "mismatch" | "source_needed" | "needs_judgement" | "not_in_reference" | "checklist";

/** GET /api/guides (list row). */
export type DgGuideSummary = {
  id: string;
  name: string;
  authority: string;
  authority_slug: string;
  state: string;
  uploaded_on: string;
  readable: boolean;
  rows_confirmed_by: string | null;
  published_on: string | null;
  /** Edition number and the date the current edition was uploaded. */
  edition: number;
  updated_on: string;
  rows: number;
  cells: number;
  decided: number;
  counts: Record<GuideCellStatus, number>;
};

export type DgGuideCellResult = {
  status: GuideCellStatus;
  guide: number | null;
  rcodes: number | null;
  unit: string;
  table: string;
  clause: string;
  page: number | null;
  note: string;
  /** What the cell adds beyond its figure, e.g. "(2.0m under LPP 3.3.22)"; such cells are decided one by one. */
  extra?: string;
};

export type DgGuideReview = {
  decision: string;
  value: string | null;
  citation: string | null;
  note: string | null;
  by: string;
  on: string;
};

export type DgGuideRow = {
  id: string;
  item: string;
  sub: string;
  key: string | null;
  values: Record<string, string | null>;
  principle: string;
  reference: string;
  guide_status: string;
  page: number;
  results: Record<string, DgGuideCellResult>;
  review: Record<string, DgGuideReview>;
};

/** GET /api/guides/{gid} (full guide). */
export type DgGuide = {
  id: string;
  name: string;
  authority: string;
  authority_slug: string;
  state: string;
  uploaded_on: string;
  links: { label?: string; url: string }[];
  rows_confirmed_by: string | null;
  rows_confirmed_on: string | null;
  published_on: string | null;
  changed_cells: [string, string][];
  readable: boolean;
  codes: string[];
  rows: DgGuideRow[];
  compared_on?: string;
  published_rules?: number;
  /** Dwelling type the guide covers ("single house" | "grouped dwelling"); null = not stated. */
  dwelling?: string | null;
  /** Edition number (1 when never re-uploaded) and its history; see engine guides.new_edition. */
  edition?: number;
  editions?: { edition: number; uploaded_on: string | null; uploaded_by: string | null; changes?: number; decisions_kept?: number }[];
  edition_changes?: DgEditionChange[];
  /** Label of a column that isn't a plain density code: a lot type ("R40-R60" -> "Cottage / Rear-Load Lots") or the
   *  rule column of a text table ("ALL"). */
  column_labels?: Record<string, string>;
  /** Titles of tables in the PDF that couldn't be read as rows. */
  tables_not_read?: string[];
  /** The PDF has no text layer and was read by OCR: every row needs checking against the PDF. */
  ocr?: boolean;
  /** GET /api/guides/{id} only: cells the R-Codes can't settle, by the local document each row cites. */
  local_documents?: DgLocalDocuments;
};

export type DgLocalCell = { row_id: string; item: string; sub: string; code: string; status: GuideCellStatus; value: string | null };

/** engine app/guide_sources.local_documents */
export type DgLocalDocuments = {
  documents: {
    cited_as: string[];
    source_id: string | null;
    source: { id: string; title: string; issuer: string; edition: string; status: string; checked_on: string | null; checked_by: string | null; url: string | null } | null;
    lot_specific: boolean;
    cells: DgLocalCell[];
  }[];
  uncited: DgLocalCell[];
  tables_not_read: string[];
};

export type DgEditionChange = {
  kind: "changed" | "added" | "removed";
  row_id: string;
  item: string;
  sub: string;
  code: string;
  before: string | null;
  after: string | null;
};

export type DgReferenceItem = {
  key: string;
  value: number;
  unit: string;
  op: string;
  table: string;
  clause: string;
  page: number;
  code?: string;
  part?: string;
  conditions?: Record<string, number>;
};

/** GET /api/reference/wa-rcodes. */
export type DgReference = {
  verified: boolean;
  library: {
    id: string;
    name: string;
    edition: string;
    links: { label?: string; url: string }[];
    notes?: string;
    verified_by: string | null;
    verified_on: string | null;
  };
  items: DgReferenceItem[];
};

export type RuleVersionStatus = "draft" | "reviewed" | "validated" | "superseded";

export type DgRuleLogEntry = {
  at: string;
  by: string;
  by_id?: string | null;
  action: string;
  note?: string | null;
  before?: Record<string, unknown>;
};

/** One entry of a rule's version history (engine app/rule_versions.py). */
export type RuleFieldValue = string | number | boolean | null | Record<string, unknown>;

export type DgRuleVersion = {
  id: number;
  library_id: string;
  rule_id: string;
  version: number;
  fields: Record<string, RuleFieldValue>;
  before: Record<string, RuleFieldValue>;
  status: RuleVersionStatus;
  effective_from: string | null;
  note: string;
  log: DgRuleLogEntry[];
  created_by: string;
  created_by_id: string | null;
  created_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  validated_by: string | null;
  validated_by_id: string | null;
  validated_on: string | null;
  verified_on?: string | null;
  verified_by?: string | null;
};

export type DgRuleFile = {
  id: string;
  library_id: string;
  title: string;
  type?: string;
  layer: string | null;
  library: string;
  library_status: string | null;
  library_version: string | number | null;
  rule_version: number | null;
  open_version: number | null;
  validated: boolean;
  validated_by: string | null;
  validated_on: string | null;
  value?: number | null;
  unit?: string;
  clause: string | null;
  source: string | null;
  severity?: string;
  corrective_action?: string;
  measure?: string;
  patterns?: string[];
  requirement?: string;
  source_id?: string | null;
  source_ref?: DgSourceRef | null;
  edition?: string | null;
  last_verified_on?: string | null;
  last_verified_by?: string | null;
  stale?: boolean;
  stale_reason?: string | null;
  archived?: boolean | null;
  db_only?: boolean;
  value_by?: { key: string; values: Record<string, number> } | null;
  value_table?: DgValueTable | null;
  applies_when?: Record<string, string[]> | null;
  /** File-only options (library JSON). */
  on_breach?: string;
  pass_note?: string;
};

/** GET /api/rules/{library_id}/{rule_id}. `file_rule` is null for a rule added in the app. */
export type DgRuleDetail = {
  rule: DgRuleFile;
  file_rule: DgRuleFile | null;
  versions: DgRuleVersion[];
  editable: string[];
  verify: { allowed: boolean; reason: string | null };
};

export type DgGateSummary = {
  cases: number;
  checks: number;
  matches: number;
  false_passes: number;
  missed: number;
  false_alarms: number;
  downgraded: number;
  errors: number;
  /** 0 to 1, or null when no check could be scored. */
  catch_rate: number | null;
  gate_met: boolean;
};

export type DgGateVerdict = "match" | "false_pass" | "missed" | "false_alarm" | "downgraded";

export type DgGateCase = {
  name: string;
  kind: "manual" | "drawing";
  checks: { rule_id: string; expected: string; actual: string | null; verdict: DgGateVerdict }[];
  error: string | null;
};

/** POST /api/accuracy/runs and GET /api/accuracy/runs/{id}; the list omits `cases`. */
export type DgGateRun = {
  id: number;
  run_at: string;
  run_by: string;
  rules_fingerprint: string;
  summary: DgGateSummary;
  cases?: DgGateCase[];
};

export type DgCompareRow = { rule_id: string; title: string; measure: string | null; from_status: Status | null; to_status: Status | null };

/** GET /api/projects/{pid}/compare/{from}/{to}. */
export type DgCompare = {
  from: string;
  to: string;
  missing_results: string[];
  measures: { key: string; label: string; unit: string; from: number | null; to: number | null; changed: boolean }[];
  findings: { new: DgCompareRow[]; resolved: DgCompareRow[]; changed: DgCompareRow[]; unchanged: DgCompareRow[] };
};

/** A limit picked by drawing values (engine app/value_table.py): ranges are from (inclusive) or over, up to (inclusive). */
export type DgRange = { from?: number; over?: number; upto?: number };
export type DgValueTableRow = { when: Record<string, DgRange>; value: number | string; on_breach?: "VERIFY"; firm?: number };
export type DgValueTable = { rows: DgValueTableRow[] };

/** GET /api/state-guides[/{state}] (engine app/state_guide.py): a state's guide, generated from its rule library. */
export type DgStateGuideCounts = { rules: number; validated: number; draft: number; stale: number };
export type DgStateGuideSummary = {
  state: string;
  name: string;
  library: { id: string; name?: string; status?: string; version?: string; source?: string } | null;
  counts: DgStateGuideCounts;
};
export type DgStateGuideRule = {
  section: "state" | "national";
  library_id: string;
  id: string;
  title: string;
  type: string | null;
  measure: string | null;
  measure_label: string | null;
  unit: string | null;
  requirement: string;
  table_key: string | null;
  table: { key: string; value: number | string; text: string; verify?: boolean; firm?: number | null }[] | null;
  applies: string;
  clause: string | null;
  source: DgSourceRef | null;
  status: "validated" | "draft" | "stale";
  status_text: string;
  open_version: boolean;
  on_breach_verify: boolean;
  explanation: string | null;
  corrective_action: string | null;
};
export type DgStateGuide = DgStateGuideSummary & { rules: DgStateGuideRule[]; national: DgStateGuideRule[]; national_counts: DgStateGuideCounts };

/** Guide accuracy (engine guide_accuracy): DesignGuard's first reading and check scored against the reviewer's work. */
export type DgGuideMisread = { row_id: string; item: string | null; sub: string | null; code: string; read: string | null; confirmed: string | null };
export type DgGuideReading<L> = {
  cells: number; correct: number; rows_read: number; tables_not_read: number; reread: boolean; edition: number;
  misread: L extends "full" ? DgGuideMisread[] : number;
  rows_removed: L extends "full" ? { row_id: string; item: string | null; sub: string | null }[] : number;
  figures_relinked: L extends "full" ? { row_id: string; item: string | null; sub: string | null; read: string | null; confirmed: string | null }[] : number;
};
export type DgGuideChecking = { agreed: number; false_match: number; caught: number; variation: number; no_call: number; undecided: number };
export type DgFalseMatch = {
  row_id: string; item: string | null; sub: string | null; code: string; guide: number | null; rcodes: number | null;
  unit: string | null; corrected: string | null; by: string | null;
};
type DgGuideAccuracyHead = { id: string; name: string; authority: string; state: string; rows_confirmed_by: string | null; rows_confirmed_on: string | null };
export type DgGuideAccuracy = DgGuideAccuracyHead & {
  reading: DgGuideReading<"full"> | null;
  checking: (DgGuideChecking & { false_matches: DgFalseMatch[] }) | null;
};
export type DgAccuracyTotals = { guides: number; confirmed: number; scored: number; cells: number; correct: number; false_match: number; caught: number; decided: number };
export type DgGuidesAccuracy = {
  guides: (DgGuideAccuracyHead & { confirmed: boolean; reading: DgGuideReading<"brief"> | null; checking: DgGuideChecking | null })[];
  states: Record<string, DgAccuracyTotals>;
  total: DgAccuracyTotals;
};
