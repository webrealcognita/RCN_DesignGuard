import type { DgLibraryRule, DgMeta, DgRange, DgSource, DgSourceRef, DgValueTable, DgValueTableRow } from "./dgTypes";

/** Rule library and rule form logic for the compliance database screens (no UI imports, unit tested). */

// ---------------------------------------------------------------- showing values

const joinPairs = (o: Record<string, unknown>, sep: string, fmt: (k: string, v: unknown) => string) =>
  Object.entries(o).map(([k, v]) => fmt(k, v)).join(sep);

/** A rule field value as text: "none", "yes"/"no", "zone: NRZ* 60, GRZ* 65", "zone: GRZ*, NRZ*; state: VIC". */
export function fmtFieldValue(v: unknown): string {
  if (v == null || v === "") return "none";
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.join(", ");
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.rows)) return `limit table: ${(o.rows as DgValueTableRow[]).map((r) => String(r.value)).join(" | ")}`;
    if (typeof o.key === "string" && o.values && typeof o.values === "object") {
      return `by ${o.key}: ${joinPairs(o.values as Record<string, unknown>, ", ", (p, n) => `${p} ${n}`)}`;
    }
    return joinPairs(o, "; ", (k, x) => `${k}: ${Array.isArray(x) ? x.join(", ") : String(x)}`);
  }
  return String(v);
}

// ---------------------------------------------------------------- limit tables (value_table)

type Measures = Pick<DgMeta, "measures" | "derived">;
const measureOf = (m: Measures, key: string) => m.measures?.[key] ?? m.derived?.[key] ?? { label: key, unit: "" };

/** "200 to 250 m²", "over 250 up to 300 m²", "up to 4.5 m", "over 1500 m²", as the engine words it. */
export function rangeText(r: DgRange, unit: string): string {
  const n = (x: number) => `${x}${unit ? ` ${unit}` : ""}`;
  if (r.upto != null) {
    if (r.from != null) return `${r.from} to ${n(r.upto)}`;
    return r.over != null ? `over ${r.over} up to ${n(r.upto)}` : `up to ${n(r.upto)}`;
  }
  return r.over != null ? `over ${n(r.over)}` : `${n(r.from ?? 0)} or more`;
}

/** A row's conditions: "site area over 300 up to 900 m², building height over 4.5 m". */
export const tableRowText = (row: DgValueTableRow, m: Measures) =>
  Object.entries(row.when).map(([k, r]) => `${measureOf(m, k).label.toLowerCase()} ${rangeText(r, measureOf(m, k).unit)}`).join(", ");

/** A row's figure: "8 m", or a formula with measure names as words ("0.25 × site area + 150"). */
export function tableValueText(v: number | string, unit: string | undefined, m: Measures): string {
  if (typeof v === "number") return `${v}${unit ? ` ${unit}` : ""}`;
  return v.replace(/[a-z_][a-z0-9_]*/g, (k) => (m.measures?.[k] || m.derived?.[k] ? measureOf(m, k).label.toLowerCase() : k)).replace(/\*/g, "×");
}

/** Edited row figures back into the table: a number, or a formula the engine checks. */
export function buildValueTable(table: DgValueTable, vals: string[]): { value_table: DgValueTable } | { error: string } {
  const rows: DgValueTableRow[] = [];
  for (const [i, row] of table.rows.entries()) {
    const v = (vals[i] ?? "").trim();
    if (!v) return { error: `Give a figure for table row ${i + 1}.` };
    rows.push({ ...row, value: /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v });
  }
  return { value_table: { rows } };
}

/** The source a rule cites as one line: "Title (Edition)", or the id when the register entry is missing. */
export function sourceLine(ref: DgSourceRef | null | undefined, id?: string | null): string {
  if (!ref) return id ?? "No source recorded";
  return ref.edition ? `${ref.title} (${ref.edition})` : ref.title;
}

// ---------------------------------------------------------------- value_by and applies_when rows

export type PairRow = { pattern: string; value: string };
export type KeyRow = { key: string; values: string };

export function valueByToRows(vb: unknown): { key: string; rows: PairRow[] } {
  const o = vb as { key?: unknown; values?: Record<string, unknown> } | null | undefined;
  if (!o || typeof o !== "object" || !o.values) return { key: "", rows: [] };
  return { key: String(o.key ?? ""), rows: Object.entries(o.values).map(([pattern, v]) => ({ pattern, value: String(v) })) };
}

/** Rows to `{key, values}`; `{ none: true }` when the person left it empty. */
export function buildValueBy(
  key: string, rows: PairRow[],
): { value_by: { key: string; values: Record<string, number> } } | { none: true } | { error: string } {
  const used = rows.filter((r) => r.pattern.trim() !== "" || r.value.trim() !== "");
  if (used.length === 0) return { none: true };
  if (!key) return { error: "Choose what the limit depends on." };
  const values: Record<string, number> = {};
  for (const r of used) {
    const p = r.pattern.trim();
    if (!p) return { error: "Every zone limit needs a pattern, such as GRZ* or NRZ1." };
    if (r.value.trim() === "" || !Number.isFinite(Number(r.value))) return { error: `The limit for ${p} must be a number.` };
    if (p in values) return { error: `${p} appears twice.` };
    values[p] = Number(r.value);
  }
  return { value_by: { key, values } };
}

export function appliesToRows(aw: unknown): KeyRow[] {
  if (!aw || typeof aw !== "object") return [];
  return Object.entries(aw as Record<string, unknown>).map(([key, v]) => ({ key, values: Array.isArray(v) ? v.join(", ") : String(v) }));
}

/** Rows to `{key: [values]}`; an empty object when there are no conditions. */
export function buildAppliesWhen(rows: KeyRow[]): { applies_when: Record<string, string[]> } | { error: string } {
  const out: Record<string, string[]> = {};
  for (const r of rows.filter((x) => x.key || x.values.trim())) {
    if (!r.key) return { error: "Choose a field for every condition." };
    const vals = r.values.split(",").map((s) => s.trim()).filter(Boolean);
    if (vals.length === 0) return { error: `Give at least one value for ${r.key}.` };
    if (r.key in out) return { error: `${r.key} appears twice. Put its values in one condition.` };
    out[r.key] = vals;
  }
  return { applies_when: out };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------- the edit form

export type EditState = {
  vals: Record<string, string>;
  archived: boolean;
  /** A limit table's rows (structure kept) and each row's figure as typed. */
  table: DgValueTable | null;
  tableVals: string[];
  vbKey: string;
  vbRows: PairRow[];
  applies: KeyRow[];
};

const SCALAR = ["title", "value", "clause", "source", "source_id", "edition", "corrective_action", "severity"];

/** What the form changes against how it started; only changed fields are sent. Returns `{ error }` for bad input. */
export function diffRuleEdit(
  editable: string[], now: EditState, start: EditState,
): { changes: Record<string, unknown> } | { error: string } {
  const changes: Record<string, unknown> = {};
  for (const f of editable.filter((x) => SCALAR.includes(x))) {
    const v = now.vals[f] ?? "";
    if (v === (start.vals[f] ?? "")) continue;
    if (f === "value") {
      if (v.trim() === "" || Number.isNaN(Number(v))) return { error: "Value must be a number." };
      changes[f] = Number(v);
    } else changes[f] = v;
  }
  if (editable.includes("applies_when")) {
    const a = buildAppliesWhen(now.applies);
    if ("error" in a) return a;
    const before = buildAppliesWhen(start.applies);
    if (!same(a, before)) changes.applies_when = a.applies_when;
  }
  if (editable.includes("value_by")) {
    const b = buildValueBy(now.vbKey, now.vbRows);
    if ("error" in b) return b;
    const before = buildValueBy(start.vbKey, start.vbRows);
    if ("value_by" in b && !same(b, before)) {
      if ("value" in changes) return { error: "Set either a single value or zone limits, not both." };
      changes.value_by = b.value_by;
    }
  }
  if (editable.includes("value_table") && now.table && start.table) {
    const t = buildValueTable(now.table, now.tableVals);
    if ("error" in t) return t;
    if (!same(t, buildValueTable(start.table, start.tableVals))) changes.value_table = t.value_table;
  }
  if (editable.includes("archived") && now.archived !== start.archived) changes.archived = now.archived;
  return { changes };
}

// ---------------------------------------------------------------- new rule

export type NewRuleForm = {
  id: string; title: string; type: string; measure: string; limit: "value" | "value_by"; value: string;
  vbKey: string; vbRows: PairRow[]; patterns: string; requirement: string; clause: string; source_id: string;
  edition: string; source: string; corrective_action: string; severity: string; applies: KeyRow[]; note: string;
};

export const emptyNewRule = (): NewRuleForm => ({
  id: "", title: "", type: "max", measure: "", limit: "value", value: "", vbKey: "zone", vbRows: [{ pattern: "", value: "" }],
  patterns: "", requirement: "", clause: "", source_id: "", edition: "", source: "", corrective_action: "", severity: "medium",
  applies: [], note: "",
});

/** The body for POST /api/rules/{library}: `{ rule, note }`, or the first thing the person has to fix. */
export function buildNewRule(f: NewRuleForm): { rule: Record<string, unknown>; note: string } | { error: string } {
  const id = f.id.trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(id)) return { error: "The rule ID needs 2 to 40 capital letters, digits or hyphens, such as VIC-A2-1." };
  for (const [k, label] of [["title", "a title"], ["clause", "the clause"], ["corrective_action", "the corrective action"]] as const) {
    if (!f[k].trim()) return { error: `Enter ${label}.` };
  }
  if (!f.source_id) return { error: "Choose the source this rule comes from." };
  if (!f.note.trim()) return { error: "Say why you are adding this rule." };
  const rule: Record<string, unknown> = {
    id, title: f.title.trim(), type: f.type, clause: f.clause.trim(), source_id: f.source_id,
    corrective_action: f.corrective_action.trim(), severity: f.severity,
  };
  if (f.type === "text_present") {
    const patterns = f.patterns.split("\n").map((s) => s.trim()).filter(Boolean);
    if (patterns.length === 0) return { error: "Enter at least one search pattern, one per line." };
    rule.patterns = patterns;
    if (f.requirement.trim()) rule.requirement = f.requirement.trim();
  } else {
    if (!f.measure) return { error: "Choose the measurement the rule checks." };
    rule.measure = f.measure;
    if (f.limit === "value") {
      if (f.value.trim() === "" || !Number.isFinite(Number(f.value))) return { error: "The limit must be a number." };
      rule.value = Number(f.value);
    } else {
      const b = buildValueBy(f.vbKey, f.vbRows);
      if ("error" in b) return b;
      if ("none" in b) return { error: "Add at least one zone limit." };
      rule.value_by = b.value_by;
    }
  }
  if (f.edition.trim()) rule.edition = f.edition.trim();
  if (f.source.trim()) rule.source = f.source.trim();
  const a = buildAppliesWhen(f.applies);
  if ("error" in a) return a;
  if (Object.keys(a.applies_when).length) rule.applies_when = a.applies_when;
  return { rule, note: f.note.trim() };
}

// ---------------------------------------------------------------- library table

export type RuleSeg = "all" | "draft" | "validated" | "open" | "stale" | "archived";

/** State code a rule's library belongs to: the state library itself, or the state listing it as council/estate. */
export function libraryStates(meta: DgMeta): Map<string, string> {
  const map = new Map<string, string>();
  for (const code of Object.keys(meta.states ?? {})) map.set(code, code);
  for (const kind of ["councils", "estates"] as const) {
    const by = meta.libraries?.[kind];
    if (!by || Array.isArray(by)) continue;
    for (const [st, libs] of Object.entries(by as Record<string, { id: string }[]>)) for (const l of libs) map.set(l.id, st);
  }
  return map;
}

export function ruleState(r: DgLibraryRule, states: Map<string, string>): string {
  if (r.layer === "national") return "national";
  return states.get(r.library_id) ?? "other";
}

export function inSegment(r: DgLibraryRule, seg: RuleSeg): boolean {
  switch (seg) {
    case "all": return true;
    case "open": return r.open_version != null;
    case "stale": return !!r.stale;
    case "archived": return !!r.archived;
    default: return (seg === "validated") === r.validated;
  }
}

export function filterRules(
  rules: DgLibraryRule[], f: { seg: RuleSeg; layer: string; state: string }, states: Map<string, string>,
): DgLibraryRule[] {
  return rules.filter(
    (r) => inSegment(r, f.seg) && (f.layer === "all" || (r.layer ?? "") === f.layer) && (f.state === "all" || ruleState(r, states) === f.state),
  );
}

// ---------------------------------------------------------------- building class and type (job details)

const BUILDING_TYPE_LABEL: Record<string, string> = {
  "single-dwelling": "Single dwelling",
  "small-second-dwelling": "Small second dwelling",
  "two-or-more-dwellings": "Two or more dwellings",
  other: "Other",
};

export const buildingClassLabel = (c: string | null | undefined) => (c ? `Class ${c}` : "Not set");
export const buildingTypeLabel = (t: string | null | undefined) => (t ? BUILDING_TYPE_LABEL[t] ?? t : "Not set");

// ---------------------------------------------------------------- sources

export type SourceForm = {
  id: string; title: string; issuer: string; jurisdiction: string; edition: string;
  published_on: string; in_force_from: string; url: string; notes: string;
};

export const emptySource = (): SourceForm => ({
  id: "", title: "", issuer: "", jurisdiction: "", edition: "", published_on: "", in_force_from: "", url: "", notes: "",
});

export const sourceToForm = (s: DgSource): SourceForm => ({
  id: s.id, title: s.title, issuer: s.issuer, jurisdiction: s.jurisdiction, edition: s.edition,
  published_on: s.published_on ?? "", in_force_from: s.in_force_from ?? "", url: s.url ?? "", notes: s.notes ?? "",
});

/** Slug an edition title into a register id suggestion: "R-Codes Vol 1 (2026)" -> "r-codes-vol-1-2026". */
export const suggestSourceId = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

/** Validated body for a source (the engine checks again). Empty dates and URL become null. */
export function buildSource(f: SourceForm, withId: boolean): { body: Record<string, unknown> } | { error: string } {
  if (withId && !/^[a-z0-9][a-z0-9-]{1,79}$/.test(f.id)) return { error: "The ID needs 2 to 80 lower-case letters, digits or hyphens." };
  for (const [k, label] of [["title", "a title"], ["issuer", "the issuer"], ["jurisdiction", "the jurisdiction"], ["edition", "the edition"]] as const) {
    if (!f[k].trim()) return { error: `Enter ${label}.` };
  }
  const url = f.url.trim();
  if (url && !/^https?:\/\//i.test(url)) return { error: "The link must start with http:// or https://." };
  const body: Record<string, unknown> = {
    title: f.title.trim(), issuer: f.issuer.trim(), jurisdiction: f.jurisdiction, edition: f.edition.trim(),
    published_on: f.published_on || null, in_force_from: f.in_force_from || null, url: url || null, notes: f.notes.trim(),
  };
  if (withId) body.id = f.id;
  return { body };
}

/** Fields that differ from the saved source, for PATCH. */
export function sourceChanges(f: SourceForm, saved: DgSource): Record<string, unknown> {
  const built = buildSource(f, false);
  if ("error" in built) return {};
  const base = buildSource(sourceToForm(saved), false);
  const was = "body" in base ? base.body : {};
  return Object.fromEntries(Object.entries(built.body).filter(([k, v]) => !same(v, was[k])));
}
