/** Display helpers for AI Estimating (browser-safe). */
import type { Consent, EstKind, EstimateSummary } from "@/lib/estTypes";

const AUD = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });
const AUD_CENTS = new Intl.NumberFormat("en-AU", { style: "currency", currency: "AUD", minimumFractionDigits: 2 });

/** "$260,557" (whole dollars), "—" for nothing. `cents` keeps two decimals (BOQ lines, rates). */
export function money(n: number | null | undefined, cents = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return (cents ? AUD_CENTS : AUD).format(n);
}

/** Signed money for differences: "+$180", "−$2,400". */
export function moneyDelta(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  if (n === 0) return "$0";
  return `${n > 0 ? "+" : "−"}${AUD.format(Math.abs(n))}`;
}

export function qty(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "—";
  return n.toLocaleString("en-AU", { maximumFractionDigits: 3 });
}

export const KIND_LABEL: Record<EstKind, string> = { MASTER: "Master", SALES: "Sales", PRODUCTION: "Production" };

export const CONSENT_LABEL: Record<Consent, string> = {
  NONE: "No AI (client has not agreed)",
  LOCAL: "AI on our own computers only",
  EXTERNAL: "AI on our computers or Claude",
};

/** One short line for an estimate's state, as people say it. */
export function stateText(e: Pick<EstimateSummary, "status" | "blocking" | "training" | "approved_by">): string {
  if (e.status === "APPROVED") return `Approved by ${e.approved_by ?? "a reviewer"}`;
  if (e.training) return "Training example (fictional): cannot be approved";
  if (e.blocking === 0) return "Ready for another estimator to approve";
  return `${e.blocking} item${e.blocking === 1 ? "" : "s"} to resolve`;
}

/** Parse a number typed by a person: blank = null; commas and spaces ignored; NaN = invalid (undefined). */
export function parseNum(text: string): number | null | undefined {
  const t = text.replace(/[,\s$]/g, "");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}
