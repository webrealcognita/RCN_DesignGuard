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

/** The comparison report (PDF) for a guide, through the web proxy. */
export const reportUrl = (id: string, code?: string) =>
  `/api/designguard/guides/${encodeURIComponent(id)}/report.pdf${code ? `?code=${encodeURIComponent(code)}` : ""}`;
