import type { TagTone } from "@/lib/dgFormat";
import type { MeasureSource, MeasureStatus, PilotMeasure } from "@/lib/qgTypes";

/** Pilot success measures: filters, labels and how values read. The engine works out every figure and status. */
export const PERIODS = [
  { value: "", label: "All time" },
  { value: "30", label: "Last 30 days" },
  { value: "90", label: "Last 90 days" },
] as const;

const first = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? "" : v ?? "");

/** 30 or 90 from the page's `days` parameter; anything else is all time (null). */
export function parsePeriod(v: string | string[] | undefined): 30 | 90 | null {
  const s = first(v);
  return s === "30" ? 30 : s === "90" ? 90 : null;
}

/** The page's `client` parameter, trimmed; null when blank or too long. */
export function parseClient(v: string | string[] | undefined): string | null {
  const s = first(v).trim();
  return s && s.length <= 150 ? s : null;
}

/** The page address for a period and client. */
export function measuresHref(days: number | null, client: string | null): string {
  const q = new URLSearchParams();
  if (days) q.set("days", String(days));
  if (client) q.set("client", client);
  const s = q.toString();
  return `/quality-gate/measures${s ? `?${s}` : ""}`;
}

export const STATUS: Record<MeasureStatus, { label: string; tone: TagTone }> = {
  MET: { label: "Met", tone: "pass" },
  NOT_MET: { label: "Not met", tone: "fail" },
  TO_AGREE: { label: "To agree", tone: "neutral" },
  NO_DATA: { label: "No data yet", tone: "neutral" },
};

export const SOURCE: Record<MeasureSource, string> = {
  "synthetic test set": "Synthetic test set",
  "pilot rounds": "Pilot rounds",
};

const one = (n: number) => String(Math.round(n * 10) / 10);

/** The value as shown: "No data yet" when there is none (never 0% or 100%); rates and days to one decimal. */
export function valueText(m: Pick<PilotMeasure, "value" | "unit">): string {
  if (m.value == null) return "No data yet";
  if (m.unit === "rate") return `${one(m.value * 100)}%`;
  if (m.unit === "days") return `${one(m.value)} ${one(m.value) === "1" ? "day" : "days"}`;
  return String(m.value);
}

const EXAMPLE: Record<PilotMeasure["unit"], string> = { count: "0", rate: "90%", days: "5 days" };

/** What a target may be, for the edit dialog. */
export const targetHint = (m: Pick<PilotMeasure, "unit" | "better">): string =>
  `One number such as ${EXAMPLE[m.unit]} (${m.better} is better) is checked as Met or Not met. Words such as To agree are shown as written.`;

/** Mirrors the engine's rule (the engine decides): 1-60 characters; with a digit, one number in the measure's unit. */
export function targetError(m: Pick<PilotMeasure, "unit" | "better">, text: string): string | null {
  const t = text.trim().replace(/\s+/g, " ");
  if (t.length < 1 || t.length > 60) return "Use 1 to 60 characters.";
  if (!/\d/.test(t)) return null;
  const hit = /^(\d+(?:\.\d+)?)\s*(%|days?)?$/i.exec(t);
  const unit = (hit?.[2] ?? "").toLowerCase();
  const units: Record<PilotMeasure["unit"], string[]> = { count: [""], rate: ["", "%"], days: ["", "day", "days"] };
  const n = hit ? Number(hit[1]) : NaN;
  const ok = hit && units[m.unit].includes(unit) && !(m.unit === "rate" && n > 100) && !(m.unit === "count" && !Number.isInteger(n));
  return ok ? null : `Write one number such as ${EXAMPLE[m.unit]} (${m.better} is better), or words such as To agree.`;
}
