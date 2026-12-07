import type { DgLibrary, DgMeta, Outcome } from "@/lib/dgTypes";

/** Status colour family: CSS variables --fail, --verify, --review, --pass (and their -bg), or neutral greys. */
export type TagTone = "fail" | "verify" | "review" | "pass" | "neutral";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Engine timestamps are naive local ISO strings ("2026-12-04T14:30:05"). Shown as written ("4 Dec 2026, 14:30"),
 * without time-zone conversion, so server and browser render the same text.
 */
export function formatStamp(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(iso ?? "");
  if (!m) return iso ?? "";
  const [, y, mo, d, h, mi] = m;
  const date = `${Number(d)} ${MONTHS[Number(mo) - 1] ?? mo} ${y}`;
  return h ? `${date}, ${h}:${mi}` : date;
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Why Gate 2 is not met, e.g. "2 false passes · 1 error · 3 missed"; empty when nothing blocks it. */
export function gateBlockers(s: { false_passes: number; missed: number; errors: number }): string {
  return [
    s.false_passes > 0 && plural(s.false_passes, "false pass", "false passes"),
    s.missed > 0 && `${s.missed} missed`,
    s.errors > 0 && plural(s.errors, "error"),
  ].filter(Boolean).join(" · ");
}

/** "4.5 m", "33.33%", "Not set": at most two decimals, trailing zeros dropped. */
export function fmtValue(v: number | null | undefined, unit: string): string {
  if (v === null || v === undefined || Number.isNaN(v)) return "Not set";
  const n = String(Math.round(v * 100) / 100);
  return unit === "%" ? `${n}%` : unit ? `${n} ${unit}` : n;
}

export const OUTCOME_TONE: Record<Outcome, TagTone> = {
  ACTION_REQUIRED: "fail",
  REVIEW_REQUIRED: "verify",
  NO_BREACHES: "pass",
};

export type LibraryKind = "councils" | "estates" | "clients";

/** Libraries offered for a kind: councils/estates by state, clients for every state. */
export function librariesFor(meta: DgMeta | null, kind: LibraryKind, state: string): DgLibrary[] {
  const libs = meta?.libraries?.[kind];
  if (!libs) return [];
  if (Array.isArray(libs)) return libs;
  return (libs as Record<string, DgLibrary[]>)[state] ?? [];
}

/** Library display name; the id when the library is no longer loaded; "Not set" when empty. */
export function libraryName(meta: DgMeta | null, kind: LibraryKind, state: string, id: string | null | undefined): string {
  if (!id) return "Not set";
  return librariesFor(meta, kind, state).find((l) => l.id === id)?.name ?? id;
}

/** "draft" or "training" for a library that is not validated, unless its name already says so. */
export function libraryStatusNote(l: DgLibrary): string | undefined {
  if (l.status !== "draft" && l.status !== "training") return undefined;
  return new RegExp(`\\b${l.status}\\b`, "i").test(l.name) ? undefined : l.status;
}
