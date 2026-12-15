/** Shapes the AI Estimating engine returns (services/estimating/app/main.py). */

export type EstKind = "MASTER" | "SALES" | "PRODUCTION";
export type Consent = "NONE" | "LOCAL" | "EXTERNAL";

export type EstInput = { value: number | null; source: string; verified: boolean };
export type EstRate = {
  material: number | null; labour: number | null; waste: number | null; pack: number | null; source: string; verified: boolean;
};
export type CustomLine = {
  code: string; trade: string; desc: string; unit: string; net: number | null; qty: number | null;
  material: number | null; labour: number | null; source: string; rateSource: string; verified: boolean;
};
export type Delta = { code: string; net: number; qty: number; reason: string; verified: boolean };

export type EstMeta = {
  client: string; project: string; region: string; revision: string; estimator: string; currency: string;
  margin: number; tax: number; contingency: number; mode: string; demo: boolean;
};

export type EstDoc = {
  meta: EstMeta;
  inputs: Record<string, EstInput>;
  rates: Record<string, EstRate>;
  custom: CustomLine[];
  deltas: Delta[];
  options: { id: string; group: string; source: string }[];
  checks: Record<string, boolean>;
  base: { direct: number; revision: string; approved: unknown } | null;
  audit: { at: string; by?: string; action: string }[];
};

export type BoqRow = {
  code: string; trade: string; desc: string; unit: string; net: number | null; qty: number | null;
  material: number | null; labour: number | null; cost: number | null; source: string; rateSource: string; formula: string;
};
export type Issue = { level: "block" | "warn"; message: string };
export type EstResult = {
  rows: BoqRow[]; issues: Issue[]; direct: number; contingency: number; sell: number | null; tax: number | null;
  total: number | null; baseCost: number | null; delta: number | null;
};

export type EstimateSummary = {
  id: string; job_ref: string; kind: EstKind; parent_id: string | null; title: string;
  status: "APPROVED" | "IN_PROGRESS"; training: boolean; version: number; ai_consent_scope: Consent; revision: string;
  direct: number; total: number | null; delta: number | null; blocking: number;
  approved_by: string | null; approved_at: string | null;
  rate_library: { id: string; client: string; version: number; reviewed_by: string; reviewed_at: string } | null;
  editors: { id: string | null; name: string }[];
  created_by: string; created_at: string; updated_at: string;
};

export type Candidate = {
  id: string; origin: "DESIGNGUARD" | "AI" | "RAPID"; field: string; value: number; source: string; reason: string;
  status: "OPEN" | "APPLIED" | "DISMISSED"; decided_by: string | null; decided_at: string | null; created_at: string;
};
export type AiRead = {
  id: string; filename: string; page: number; status: "RUNNING" | "DONE" | "FAILED"; error: string | null;
  notes: string | null; provider: string | null; model: string | null; found: number; started_by: string;
  started_at: string; finished_at: string | null;
};

export type EstimateDetail = EstimateSummary & {
  doc: EstDoc; result: EstResult; candidates: Candidate[]; reads: AiRead[];
  children: EstimateSummary[]; parent: EstimateSummary | null;
};

export type EstField = { key: string; label: string; unit: string; group: string };
export type EstRule = { code: string; trade: string; desc: string; unit: string; inputs: string[]; waste: number; pack: number };
export type RapidDef = { key: string; label: string; unit: string };
export type EstMetaInfo = {
  fields: EstField[]; rules: EstRule[]; checks: Record<string, string>; ai_fields: string[];
  rapid: { variables: RapidDef[]; elements: RapidDef[]; max_scenarios: number; scope: string };
};

export type LibraryRate = { material: number | null; labour: number | null; waste: number | null; pack: number | null; source: string };
export type RateLibrary = {
  id: string; client: string; region: string; effective_date: string | null; status: "DRAFT" | "REVIEWED"; version: number;
  last_editor: string; reviewed_by: string | null; reviewed_at: string | null; created_at: string; updated_at: string;
  missing: string[]; rates?: Record<string, LibraryRate>;
};

export type RapidScenario = { name: string; values: Record<string, number | null> };
export type RapidReference = {
  name: string; date: string; source: string; client: string; region: string; currency: string;
  area: number | null; cost: number | null; factor: number | null;
};
export type RapidDoc = {
  client: string; region: string; currency: string; rateSource: string; rateDate: string;
  basis: "Illustrative" | "Builder-approved"; scope: string;
  margin: number | null; tax: number | null; overhead: number | null; contingency: number | null;
  low: number | null; high: number | null; target: number | null; market: number | null; marketSource: string;
  rateFactor: number | null; rates: Record<string, number | null>; scenarios: RapidScenario[]; references: RapidReference[];
};
export type RapidRow = { key: string; label: string; unit: string; qty: number; rate: number; factor: number; cost: number };
export type RapidResult = {
  name: string; issues: string[]; flags?: string[]; rows?: RapidRow[]; area?: number; living?: number; roof?: number;
  direct?: number; overhead?: number; contingency?: number; cost?: number; sellEx?: number; sell?: number;
  low?: number; high?: number; maxCost?: number | null; targetMargin?: number | null; gap?: number | null;
  priceGap?: number | null; perM2?: number;
};
export type RapidSummary = {
  id: string; job_ref: string | null; title: string; version: number; created_by: string; created_at: string;
  updated_at: string; client: string; region: string; scenarios: number; ready: number;
  lowest: number | null; highest: number | null;
};
export type RapidDetail = RapidSummary & {
  doc: RapidDoc; results: RapidResult[];
  references: ({ name: string; date: string; source: string; normalised: number } | null)[];
};

/** Result of starting (or feeding) the measured estimate from a concept option. */
export type HandoverOut = { estimate_id: string; created: boolean; suggestions: number };

export type EstAiStatus = { configured: boolean; ready: boolean; reason?: string | null; provider?: string; location?: string | null };
