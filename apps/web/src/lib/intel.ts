import "server-only";
import { EngineError, ENGINE_TIMEOUT } from "@/lib/designguard";
import { encodeActingUser, type ActingUser } from "@/lib/engine";

export type IntelStatus = "REVIEWED" | "DRAFT" | "STALE" | "RETIRED";
export type IntelCategory = "technical" | "client" | "workflow";
export type IntelKind = "RULE" | "SOURCE" | "GUIDE" | "KNOWLEDGE" | "RATE_LIBRARY" | "PRODUCT_RANGE";
export type StatusCounts = Record<IntelStatus, number>;

export type IntelEntry = {
  id: string; module: "designguard" | "quality_gate" | "estimating" | "land_to_home"; kind: IntelKind; subkind: string | null;
  category: IntelCategory; title: string; body: string; client: string | null; region: string | null;
  status: IntelStatus; status_note: string | null; source: string | null; owner: string | null;
  version: string | null; review_due: string | null; updated_on: string | null; link: string | null; synced_at: string;
};
export type IntelSearch = { total: number; results: IntelEntry[] };
export type IntelModule = {
  module: string; connected: boolean; last_try_at: string | null; last_ok_at: string | null; entries: number;
  error: string | null;
};
export type IntelOverview = {
  by_category: Record<IntelCategory, StatusCounts>; by_kind: Record<IntelKind, StatusCounts>;
  clients: ({ client: string } & StatusCounts)[]; modules: IntelModule[];
  last_run: { started_at: string; finished_at: string | null; started_by: string } | null;
  syncing: boolean; sync_minutes: number; review_days: number;
};

export const INTEL_STATUSES: IntelStatus[] = ["REVIEWED", "DRAFT", "STALE", "RETIRED"];
export const INTEL_CATEGORIES: IntelCategory[] = ["technical", "client", "workflow"];
export const INTEL_KINDS: IntelKind[] = ["RULE", "SOURCE", "GUIDE", "KNOWLEDGE", "RATE_LIBRARY", "PRODUCT_RANGE"];

/** AI Intelligence Engine client: service token plus the signed-in user (the engine shows only their modules). */
export async function intelCall(path: string, user: ActingUser, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Service-Token", process.env.ENGINE_SERVICE_TOKEN ?? "");
  headers.set("X-Acting-User", encodeActingUser(user));
  try {
    return await fetch(`${process.env.INTELLIGENCE_URL}${path}`, {
      ...init, headers, cache: "no-store", signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new EngineError(ENGINE_TIMEOUT, "The AI Intelligence Engine is still working on this. Refresh in a minute.");
    }
    throw new EngineError(503, "AI Intelligence Engine not reachable.");
  }
}

export async function intelJson<T>(path: string, user: ActingUser, init: RequestInit = {}): Promise<T> {
  const res = await intelCall(path, user, init);
  if (!res.ok) {
    let msg = `AI Intelligence Engine error (${res.status}).`;
    try {
      const d = (await res.json())?.detail;
      if (typeof d === "string") msg = d;
    } catch {
      /* keep default */
    }
    throw new EngineError(res.status, msg);
  }
  return (await res.json()) as T;
}

export type SearchFilters = { q?: string; client?: string; category?: string; kind?: string; status?: string };

/** Only known filter values reach the engine; anything else is dropped. */
export function searchQuery(f: SearchFilters, limit = 50): string {
  const p = new URLSearchParams({ limit: String(limit) });
  const text = (f.q ?? "").trim().slice(0, 200);
  const client = (f.client ?? "").trim().slice(0, 150);
  if (text) p.set("q", text);
  if (client) p.set("client", client);
  if (f.category && (INTEL_CATEGORIES as string[]).includes(f.category)) p.set("category", f.category);
  if (f.kind && (INTEL_KINDS as string[]).includes(f.kind)) p.set("kind", f.kind);
  if (f.status && (INTEL_STATUSES as string[]).includes(f.status)) p.set("status", f.status);
  return `?${p.toString()}`;
}

export const getIntelOverview = (user: ActingUser) => intelJson<IntelOverview>("/api/overview", user);
export const searchIntel = (user: ActingUser, f: SearchFilters) => intelJson<IntelSearch>(`/api/search${searchQuery(f)}`, user);
