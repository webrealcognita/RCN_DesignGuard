/** Land-to-Home engine shapes (browser-safe). */

export type LimitKey = "front" | "rear" | "left" | "right" | "coverage" | "permeable" | "height" | "maxStoreys";
export const LIMIT_KEYS: LimitKey[] = ["front", "rear", "left", "right", "coverage", "permeable", "height", "maxStoreys"];

export type DesignStatus = "FITS" | "OVER_BUDGET" | "RETAINING_REVIEW" | "NOT_SUITABLE";
export type CheckStatus = "PASS" | "FAIL" | "REVIEW" | "VERIFY";
export type Consent = "NONE" | "LOCAL" | "EXTERNAL";

export type Product = {
  name: string; type: string; width: number; depth: number; area: number; beds: number; storeys: number; height: number;
  base: number; living: string; mirror: boolean; mirrorCost: number;
};

export type RangeSummary = {
  id: string; name: string; client: string; training: boolean; status: "DRAFT" | "REVIEWED"; version: number;
  last_editor: string | null; reviewed_by: string | null; reviewed_at: string | null; updated_at: string; designs: number;
};
export type RangeDetail = Omit<RangeSummary, "designs"> & { products: Product[]; last_editor_id: string | null };

export type Limit = {
  value: number | null; source: string; from: "MANUAL" | "DESIGNGUARD"; rule_id: string | null; clause: string | null;
  validated: boolean; on_breach: string | null;
};
export type Rect = { name: string; x: number; y: number; w: number; d: number };

export type L2hDoc = {
  lot: {
    address: string; state: string; council: string; estate: string; zone: string; density_code: string;
    building_type: string; lat: number | null; lon: number | null; width: number | null; depth: number | null;
    facing: string; corner: boolean; soil: string; overlays: string; land_cost: number | null; source: string;
    verified: boolean;
  };
  limits: Record<LimitKey, Limit>;
  exclusions: Rect[];
  exclusions_confirmed: boolean;
  costs: {
    site_base: number | null; slope_rate: number | null; fall: number | null; contingency: number | null;
    paving: number | null; facade: number | null; estate: number | null; services: number | null; source: string;
  };
  terrain: {
    mode: "off" | "corners" | "grid"; source: string; survey_date: string; datum: string;
    corners: { fl: number | null; fr: number | null; rl: number | null; rr: number | null } | null;
    grid: unknown; fixed: number | null; rates: Record<string, number | null>; rate_source: string;
    rate_library?: { id: string; label: string; cutRate: number; importRate: number };
  };
  brief: { budget: number | null; bedrooms: number | null; product_type: string };
  plan: {
    name: string; revision: string; measured: boolean; height: number | null; storeys: number | null; parts: Rect[];
    mode: "auto" | "fixed"; x: number | null; y: number | null; mirror: boolean;
  };
};

export type Earthworks = {
  rl: number; cut: number; fill: number; cost: number; peak: number; range: [number, number]; review: boolean;
  source: string; notes: string[]; walls: { side: string; length: number; face: number; peak: number; cost: number }[];
} & Record<string, unknown>;
export type Placement = {
  rect: { x: number; y: number; w: number; d: number }; side: string; mirrored: boolean; solar: number; score: number;
  build: number; total: number; breakdown: Record<string, number>; earthworks: Earthworks | null;
};
export type DesignResult = {
  product: Product; footprint: number; coverage: number; permeability: number; failures: string[];
  best: Placement | null; status: DesignStatus; status_text: string; placements: number; range: [number, number] | null;
};
export type MatchResult = {
  results: DesignResult[]; warnings: string[]; disclaimer: string; engineVersion: string; area: number;
  env: { x: number; y: number; w: number; d: number }; obs: Rect[]; run_by: string; run_at: string; training: boolean;
  catalogue: { id: string; name: string; status: string; training: boolean; version: number };
};
export type PlanRow = {
  name: string; status: CheckStatus; actual: number | null; limit: number | null; note: string; action: string;
  limits: LimitKey[]; source: string; rule_ids: string[];
};
export type PlanResult = {
  outcome: "ACTION_REQUIRED" | "REVIEW_REQUIRED" | "NO_BREACHES"; outcome_text: string;
  counts: Record<CheckStatus, number>; has_fit: boolean; confirmed: boolean; rows: PlanRow[]; limitations: string[];
  plan: { name: string; revision: string; measured: boolean; width: number; depth: number };
};
export type Chosen = {
  name: string; product: Product; best: Placement; status: DesignStatus; coverage: number; permeability: number;
  chosen_by: string; chosen_at: string;
};
export type AiNote = {
  status: "RUNNING" | "DONE" | "FAILED"; of: number; started_by: string; started_at: string; finished_at?: string;
  summary?: string; trade_offs?: string[]; missing_evidence?: string[]; next_steps?: string[];
  best_design_index?: number | null; provider?: string; model?: string; error?: string;
};
export type HistoryEntry = { id: number; at: string; actor: string; action: string; detail: string };

export type AssessmentSummary = {
  id: string; job_ref: string | null; title: string; client: string; training: boolean; catalogue_id: string | null;
  version: number; result_of: number | null; result_stale: boolean; chosen: string | null; updated_at: string;
  created_by: string;
};

export type AssessmentDetail = {
  id: string; job_ref: string | null; title: string; client: string; training: boolean; catalogue_id: string | null;
  doc: L2hDoc; version: number; result: MatchResult | null; plan_result: PlanResult | null; chosen: Chosen | null;
  ai_consent_scope: Consent; ai_note: AiNote | null; rapid: { id: string; by: string; at: string; design: string } | null;
  created_by: string; created_at: string; updated_at: string;
  result_stale: boolean; plan_stale: boolean; chosen_stale: boolean; ai_stale: boolean;
  catalogue: { id: string; name: string; status: string; training: boolean; version: number } | null;
  summary: { headline: string; points: string[]; next_steps: string[] } | null;
  history: HistoryEntry[];
};

export type L2hMeta = {
  states: string[]; limits: Record<LimitKey, string>; statuses: Record<DesignStatus, string>;
  rates: { key: string; label: string; min: number; max: number }[];
} & Record<string, unknown>;

export type L2hAiStatus = { configured: boolean; ready: boolean; reason?: string | null };

export type BatchLot = { ref: string; error?: string; designs?: { name: string; status: DesignStatus; status_text: string; failures: string[]; build: number | null; earthworks: number | null }[] };
export type BatchOut = { catalogue: { id: string; name: string; status: string; training: boolean }; training: boolean; lots: BatchLot[]; run_at: string; disclaimer: string };
