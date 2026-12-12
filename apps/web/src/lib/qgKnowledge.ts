import type { CheckResult, KbEntry, KbFields, KbKind, KbState, QgEvent } from "@/lib/qgTypes";

/** Intelligence knowledge base: labels, the form, filters and what the round page offers. The engine decides. */
export const KIND_LABEL: Record<KbKind, string> = {
  CLIENT_STANDARD: "Client standard",
  REGIONAL_REQUIREMENT: "Regional requirement",
  INTERNAL_PROCEDURE: "Internal procedure",
  HISTORICAL_ERROR: "Historical error",
};

export const STATE_LABEL: Record<KbState, string> = {
  DRAFT: "Draft",
  REVIEWED: "Reviewed",
  OVERDUE: "Review overdue",
  RETIRED: "Retired",
};

export const STATE_COLOR: Record<KbState, string> = {
  DRAFT: "var(--review)",
  REVIEWED: "var(--pass)",
  OVERDUE: "var(--fail)",
  RETIRED: "var(--muted)",
};

/** Whether the AI reads it (as reference, for rounds it matches), in one sentence. */
export const AI_TEXT: Record<KbState, string> = {
  REVIEWED: "Sent to the AI as reference only, for rounds of this client and region.",
  DRAFT: "Not sent to the AI: someone other than the last editor must review it first.",
  OVERDUE: "Not sent to the AI: the review date has passed. Edit it with a new review date, then have it reviewed.",
  RETIRED: "Not sent to the AI: retired. Kept for the record.",
};

export const scopeText = (e: Pick<KbEntry, "client" | "region">): string =>
  `${e.client ?? "All clients"} · ${e.region ?? "All regions"}`;

/** Why the Review button cannot be used now; null when it can. */
export function reviewBlock(e: KbEntry, userId: string, today: string): string | null {
  if (e.state === "RETIRED") return "Retired entries cannot be reviewed.";
  if (e.state === "REVIEWED") return "This version is already reviewed.";
  if (e.review_due < today) return "The review date has passed: edit the entry to set a new date first.";
  if (e.last_edited_by_id && e.last_edited_by_id === userId) return "You made the last edit, so someone else must review it.";
  return null;
}

export type KbForm = { kind: KbKind; client: string; region: string; title: string; body: string; source: string; owner: string; review_due: string };

const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

export const emptyForm = (today: string): KbForm => ({
  kind: "CLIENT_STANDARD", client: "", region: "", title: "", body: "", source: "", owner: "", review_due: addDays(today, 365),
});

export const formFrom = (e: KbEntry): KbForm => ({
  kind: e.kind, client: e.client ?? "", region: e.region ?? "", title: e.title, body: e.body, source: e.source,
  owner: e.owner ?? "", review_due: e.review_due,
});

const between = (v: string, lo: number, hi: number) => v.trim().length >= lo && v.trim().length <= hi;

/** The first problem with the form as a plain sentence (the engine checks again). */
export function formError(f: KbForm, today: string): string | null {
  if (!between(f.title, 3, 200)) return "Title: use 3 to 200 characters.";
  if (!between(f.body, 3, 4000)) return "Text: use 3 to 4000 characters.";
  if (!between(f.source, 2, 500)) return "Source: name the document or give its link (2 to 500 characters).";
  if (f.client.trim().length > 150 || f.region.trim().length > 150) return "Client and region: use at most 150 characters.";
  if (f.owner.trim().length > 120) return "Owner: use at most 120 characters.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.review_due)) return "Review date: choose a date.";
  if (f.review_due < today) return "Review date: choose today or a later date.";
  return null;
}

/** The engine body: trimmed text, blank client/region/owner as null (null client or region = every one). */
export function formBody(f: KbForm): KbFields {
  const opt = (v: string) => v.trim() || null;
  return {
    kind: f.kind, client: opt(f.client), region: opt(f.region), title: f.title.trim(), body: f.body.trim(),
    source: f.source.trim(), owner: opt(f.owner), review_due: f.review_due,
  };
}

/** List filters. `client`: "" any, ALL_CLIENTS only entries for every client, else that exact client. */
export const ALL_CLIENTS = "*";
export type KbFilter = { kind: KbKind | ""; state: KbState | ""; client: string };

export function filterEntries(entries: KbEntry[], f: KbFilter): KbEntry[] {
  return entries.filter((e) =>
    (!f.kind || e.kind === f.kind)
    && (!f.state || e.state === f.state)
    && (!f.client || (f.client === ALL_CLIENTS ? e.client === null : e.client === f.client)));
}

export const clientOptions = (entries: KbEntry[]): string[] =>
  [...new Set(entries.map((e) => e.client).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b));

const FIELD_LABEL: Record<keyof KbFields, string> = {
  kind: "kind", client: "client", region: "region", title: "title", body: "text", source: "source", owner: "owner",
  review_due: "review date",
};

export const changedText = (changed: (keyof KbFields)[]): string => changed.map((k) => FIELD_LABEL[k] ?? k).join(", ");

/** Round page: a FAIL or REVIEW check can become a draft historical error. */
export const canAddCheck = (result: CheckResult): boolean => result === "FAIL" || result === "REVIEW";

export type RoundReturn = { id: number; by: "Team Leader" | "QA/QC"; note: string; ts: string; actor: string };

/** Team Leader and QA/QC returns of a round, newest first (the engine sends events newest first). */
export function roundReturns(events: QgEvent[]): RoundReturn[] {
  const by = { lead_returned: "Team Leader", qa_returned: "QA/QC" } as const;
  return events
    .filter((e): e is QgEvent & { kind: keyof typeof by } => e.kind in by)
    .map((e) => ({ id: e.id, by: by[e.kind], note: typeof e.detail.note === "string" ? e.detail.note : "", ts: e.ts, actor: e.actor_name }));
}
