/**
 * How AI Estimating uses the other modules' data (browser-safe, no engine calls).
 * DesignGuard reads compliance figures, not take-off quantities: only the figures that mean the same thing in an
 * estimate are offered, and only as suggestions the estimator checks.
 */
import type { RoundSummary } from "@/lib/qgTypes";

type Evidence = { source?: string; page?: number; ocr?: boolean; pdf_geometry?: boolean };
export type DgMeasure = {
  label: string; unit: string; value: number | null; source: string | null; conflict?: boolean;
  evidence?: Evidence[]; unconfirmed?: string[] | boolean;
};

export const DG_TO_ESTIMATE: { dg: string; field: string; note: string }[] = [
  { dg: "building_footprint_m2", field: "slab", note: "check it matches the slab edge (it may include porch or alfresco)" },
  { dg: "ceiling_height_m", field: "height", note: "minimum ceiling height; check the framed wall height" },
];

export type SuggestionItem = { field: string; value: number; source: string; reason: string };

/** DesignGuard figures that fill a concept option's inputs (AI Rapid Estimate). */
export const DG_TO_RAPID: { dg: string; field: string; note: string }[] = [
  { dg: "gross_floor_area_m2", field: "ground", note: "check it leaves out the garage and porch; split it if there is an upper floor" },
  { dg: "wall_height_m", field: "groundHeight", note: "external wall height from the drawings" },
];

/** DesignGuard's resolved figures -> suggestions. Missing, conflicting and negative values are skipped. */
export function designguardSuggestions(
  measures: Record<string, DgMeasure | undefined>, map: typeof DG_TO_ESTIMATE = DG_TO_ESTIMATE,
): SuggestionItem[] {
  const out: SuggestionItem[] = [];
  for (const m of map) {
    const d = measures[m.dg];
    if (!d || d.value === null || !Number.isFinite(d.value) || d.value < 0 || d.conflict) continue;
    const where = (d.evidence ?? []).filter((e) => e.source)
      .map((e) => `${e.source}${e.page ? ` p.${e.page}` : ""}`).filter((v, i, a) => a.indexOf(v) === i).slice(0, 3);
    const how = d.source === "manual" ? "entered by hand in DesignGuard" : "read from the drawing";
    const unconfirmed = Array.isArray(d.unconfirmed) ? d.unconfirmed.length > 0 : !!d.unconfirmed;
    out.push({
      field: m.field,
      value: d.value,
      source: `${d.label} ${d.value} ${d.unit}, ${how}${where.length ? ` (${where.join(", ")})` : ""}${unconfirmed ? "; not confirmed by the text layer" : ""}`.slice(0, 500),
      reason: m.note,
    });
  }
  return out;
}

/** Quality Gate rounds that changed the drawings after the estimate was approved (step 8 of the roadmap: revise). */
export function roundsAfterApproval(approvedAt: string | null, rounds: Pick<RoundSummary, "round_no" | "closed_at">[]): number[] {
  if (!approvedAt) return [];
  const t = Date.parse(approvedAt);
  return rounds.filter((r) => r.closed_at && Date.parse(r.closed_at) > t).map((r) => r.round_no).sort((a, b) => a - b);
}
