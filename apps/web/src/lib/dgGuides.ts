import type { DgGuide, DgGuideCellResult, DgGuideReview, DgGuideRow, DgGuideSummary, GuideCellStatus } from "./dgTypes";

export const RESULT_LABEL: Record<GuideCellStatus, string> = {
  match: "Matches R-Codes",
  mismatch: "Differs from R-Codes",
  source_needed: "Source needed",
  needs_judgement: "Needs judgement",
  not_in_reference: "Not in reference",
  checklist: "Checklist (no figure)",
};

export const DWELLINGS = [
  { value: "", label: "Not stated" },
  { value: "single house", label: "Single houses" },
  { value: "grouped dwelling", label: "Grouped / multiple dwellings" },
] as const;

export const DECISION_LABEL: Record<string, string> = {
  accept: "Guide value accepted",
  correct: "Corrected",
  not_applicable: "Not applicable",
};

export const AUTHORITIES = [
  { value: "council", label: "Council" },
  { value: "estate", label: "Estate" },
  { value: "state", label: "State-wide" },
] as const;

export function guideStatus(g: DgGuideSummary): string {
  if (!g.readable) return "Text not readable";
  if (g.published_on) return `Published ${g.published_on}`;
  if (g.decided > 0) return "In review";
  return "Not checked";
}

export const isValidSlug = (s: string) => /^[a-z0-9-]+$/.test(s);

export type GuideLink = { label: string; url: string };

/** One "label | url" per line; lines without an http(s) address are dropped. */
export function parseLinks(text: string): GuideLink[] {
  return String(text || "")
    .split("\n")
    .map((l) => l.split("|").map((x) => x.trim()))
    .filter((p) => p.length === 2 && /^https?:\/\//.test(p[1]))
    .map(([label, url]) => ({ label, url }));
}

export const linksToText = (links: { label?: string; url: string }[]) =>
  links.map((l) => `${l.label ?? ""} | ${l.url}`).join("\n");

/** "primary_street_setback_m" -> "Primary street setback (m)". */
export function keyLabel(k: string): string {
  const m = k.match(/^(.*?)_(m2|m|pct)$/);
  const base = (m ? m[1] : k).replace(/_/g, " ");
  return base.charAt(0).toUpperCase() + base.slice(1) + (m ? ` (${{ m: "m", m2: "m²", pct: "%" }[m[2] as "m" | "m2" | "pct"]})` : "");
}

export const unitSuffix = (u: string) => (u === "m2" ? " m²" : u === "%" ? "%" : u ? ` ${u}` : "");

export type GuideCell = { r: DgGuideRow; code: string; res?: DgGuideCellResult; dec?: DgGuideReview };

export function guideCells(g: Pick<DgGuide, "rows">): GuideCell[] {
  return g.rows.flatMap((r) =>
    Object.keys(r.values).map((code) => ({ r, code, res: (r.results ?? {})[code], dec: (r.review ?? {})[code] })),
  );
}

export const isDecided = (c: GuideCell) => !!c.dec?.decision;

export type GuideStepTab = "rows" | "results" | "publish";

/** Guide flow: confirm rows (the check runs with it) -> decide each figure -> publish. Why a tab can't open yet. */
export function guideLocks(g: Pick<DgGuide, "rows" | "rows_confirmed_by">): Record<GuideStepTab, string | null> {
  const rows = g.rows_confirmed_by ? null : "Confirm the rows first";
  const decided = guideCells(g).some((c) => c.res && isDecided(c));
  return { rows: null, results: rows, publish: rows ?? (decided ? null : "Decide at least one figure first") };
}

/** The one thing to do next on a guide, with the tab it happens on (null when there is nothing left to do). */
export function guideNext(
  g: Pick<DgGuide, "rows" | "rows_confirmed_by" | "published_on" | "changed_cells" | "edition">,
  refVerified: boolean,
): { tab: GuideStepTab | null; title: string; text: string } {
  if (!g.rows_confirmed_by) {
    return { tab: "rows", title: "Step 1 of 3: confirm the rows", text: "Compare each row with the table in the guide PDF, correct anything read wrongly, then confirm. The check against the R-Codes runs with it." };
  }
  const checked = guideCells(g).filter((c) => c.res);
  const left = checked.filter((c) => !isDecided(c)).length;
  if (!refVerified) {
    return { tab: "results", title: "Step 2 of 3: verify the reference, then decide", text: "A reviewer verifies the R-Codes reference library first (Open the reference), then decides each figure." };
  }
  if (left) {
    return { tab: "results", title: `Step 2 of 3: decide each figure (${left} left)`, text: "Accept, correct or mark each figure not applicable. Download the comparison report (PDF) to check it with the compliance team." };
  }
  if (!g.published_on || g.changed_cells.length) {
    return { tab: "publish", title: "Step 3 of 3: publish the verified rules", text: "Publishing makes the decided figures rules. Jobs with this council or estate are then checked against them." };
  }
  return { tab: null, title: "Rules published", text: `Edition ${g.edition ?? 1} is in use on drawings. To correct the guide, upload a new edition.` };
}

/** Undecided cells "Accept all matches" takes: plain matches whose guide text adds nothing (mirrors the engine). */
export const isPlainMatch = (c: GuideCell) => c.res?.status === "match" && !c.res.extra && !isDecided(c);

export type ResultFilter = "attention" | "mismatch" | "source_needed" | "needs_judgement" | "checklist" | "undecided" | "all";

export const FILTERS: [ResultFilter, string][] = [
  ["attention", "Needs attention"], ["mismatch", "Differs"], ["source_needed", "Source needed"],
  ["needs_judgement", "Needs judgement"], ["checklist", "Checklist"], ["undecided", "Undecided"], ["all", "All"],
];

export function cellFilter(f: ResultFilter): (c: GuideCell) => boolean {
  return (c) => {
    if (!c.res) return false;
    if (f === "all") return true;
    if (f === "undecided") return !isDecided(c);
    if (f === "attention") return c.res.status !== "match" && !isDecided(c);
    if (f === "needs_judgement") return c.res.status === "needs_judgement" || c.res.status === "not_in_reference";
    return c.res.status === f;
  };
}

export const RESULT_TONE: Record<GuideCellStatus, "pass" | "fail" | "verify" | "review" | "neutral"> = {
  match: "pass", mismatch: "fail", source_needed: "verify", needs_judgement: "review", not_in_reference: "neutral",
  checklist: "neutral",
};

/** Browser-side JSON call to a global proxy route; resolves `{ data }` or `{ error }` with a readable message. */
export async function dgCall<T = unknown>(
  path: string, method: string, body?: unknown,
): Promise<{ data: T; error?: undefined } | { data?: undefined; error: string }> {
  try {
    const res = await fetch(`/api/designguard/${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) return { data: json as T };
    return { error: typeof json?.error === "string" ? json.error : `The request failed (${res.status}).` };
  } catch {
    return { error: "Could not reach the platform. Check your connection and try again." };
  }
}

/** A guide's PDF through the web proxy: the guide in the compliance team's own format with the check, or with
 *  `detailed` the long comparison report (every figure, R-Codes table and clause, local documents). */
export const reportUrl = (id: string, code?: string, detailed = false) => {
  const q = new URLSearchParams();
  if (code) q.set("code", code);
  if (detailed) q.set("format", "detailed");
  return `/api/designguard/guides/${encodeURIComponent(id)}/report.pdf${q.toString() ? `?${q}` : ""}`;
};

/** A guide column's name: a density code ("R40"), a lot type with its code range ("R40–R60 · Cottage / Rear-Load Lots")
 *  or the rule column of a text table ("Rule"). */
export function codeLabel(g: Pick<DgGuide, "column_labels">, code: string): string {
  if (code === "ALL") return "Rule";
  const range = code.replace(/^(R[\d.]+)-(R[\d.]+)$/, "$1–$2");
  const label = g.column_labels?.[code];
  return label ? `${range} · ${label}` : range;
}

/** Only WA guides are checked against a reference (R-Codes Volume 1); others don't wait for it to be verified. */
export const comparesWithReference = (g: Pick<DgGuide, "state">) => (g.state || "WA") === "WA";

/** Columns the report can be limited to (the proxy forwards only these): density codes, code ranges, and zones or
 *  instruments named by a short key ("GRZ", "SLHC", "Clause 54", "Building Regs 2018"). */
export const isReportCode = (code: string) =>
  /^R(-MD)?\d{1,3}(\.\d)?(-R\d{1,3}(\.\d)?)?$/i.test(code) || /^[A-Z][A-Za-z0-9.]{1,19}( [A-Za-z0-9.]{1,12}){0,3}$/.test(code);
