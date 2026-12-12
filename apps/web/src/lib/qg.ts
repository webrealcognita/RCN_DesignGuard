import "server-only";
import { EngineError, ENGINE_TIMEOUT } from "@/lib/designguard";
import { encodeActingUser, type ActingUser } from "@/lib/engine";
import type {
  AccuracyRun, AiStatus, KbEntry, KbHistoryItem, PilotMeasures, QgMetrics, RdmsStatus, RoundDetail, RoundSummary,
  RulePack,
} from "@/lib/qgTypes";

/** Client approval link token: `secrets.token_urlsafe(36)` = 48 URL-safe characters (some slack either side). */
export const CLIENT_TOKEN_RE = /^[A-Za-z0-9_-]{40,64}$/;

/** Quality Gate engine client. `user` null = a public call (client approval link): service token only. */
export async function qgCall(path: string, user: ActingUser | null, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Service-Token", process.env.ENGINE_SERVICE_TOKEN ?? "");
  if (user) headers.set("X-Acting-User", encodeActingUser(user));
  try {
    return await fetch(`${process.env.QUALITY_GATE_URL}${path}`, {
      ...init,
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new EngineError(ENGINE_TIMEOUT, "Quality Gate is still working on this. Refresh in a minute.");
    }
    throw new EngineError(503, "Quality Gate engine not reachable.");
  }
}

/** Engine `{detail}` as a readable message. */
export async function qgDetail(res: Response): Promise<string> {
  try {
    const d = (await res.json())?.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && typeof d[0]?.msg === "string") return String(d[0].msg).replace(/^Value error, /, "");
  } catch {
    /* keep default */
  }
  return `Quality Gate engine error (${res.status}).`;
}

export async function qgJson<T>(path: string, user: ActingUser | null, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  const res = await qgCall(path, user, init, timeoutMs);
  if (!res.ok) throw new EngineError(res.status, await qgDetail(res));
  return (await res.json()) as T;
}

export const jsonBody = (body: unknown, method = "POST"): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export function listRounds(user: ActingUser, jobRef?: string): Promise<RoundSummary[]> {
  const q = jobRef ? `?job_ref=${encodeURIComponent(jobRef)}` : "";
  return qgJson<RoundSummary[]>(`/api/rounds${q}`, user);
}

export async function getRound(user: ActingUser, id: string): Promise<RoundDetail | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const res = await qgCall(`/api/rounds/${id}`, user);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineError(res.status, await qgDetail(res));
  return (await res.json()) as RoundDetail;
}

/** AI assist status for the screens; null when the engine cannot say (shown as not connected). */
export async function getAiStatus(user: ActingUser): Promise<AiStatus | null> {
  try {
    return await qgJson<AiStatus>("/api/ai/status", user);
  } catch (e) {
    console.error("Quality Gate AI status failed", e);
    return null;
  }
}

/** RDMS sync mode and queue for the home page; null when the engine cannot say. */
export async function getRdmsStatus(user: ActingUser): Promise<RdmsStatus | null> {
  try {
    return await qgJson<RdmsStatus>("/api/rdms/status", user);
  } catch (e) {
    console.error("Quality Gate RDMS status failed", e);
    return null;
  }
}

/** The latest AI accuracy runs on the synthetic test set, newest first (without their cases). */
export function listAccuracyRuns(user: ActingUser): Promise<AccuracyRun[]> {
  return qgJson<AccuracyRun[]>("/api/accuracy/runs", user);
}

/** One accuracy run with its cases; null for an unknown id. */
export async function getAccuracyRun(user: ActingUser, id: string): Promise<AccuracyRun | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const res = await qgCall(`/api/accuracy/runs/${id}`, user);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineError(res.status, await qgDetail(res));
  return (await res.json()) as AccuracyRun;
}

/** Every knowledge entry, newest change first (the page filters them). */
export function listKb(user: ActingUser): Promise<KbEntry[]> {
  return qgJson<KbEntry[]>("/api/kb", user);
}

/** One knowledge entry and its history; null for an unknown id. */
export async function getKb(user: ActingUser, id: string): Promise<{ entry: KbEntry; history: KbHistoryItem[] } | null> {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const res = await qgCall(`/api/kb/${id}`, user);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineError(res.status, await qgDetail(res));
  const history = await qgJson<KbHistoryItem[]>(`/api/kb/${id}/history`, user);
  return { entry: (await res.json()) as KbEntry, history };
}

/** The installed rule pack files (read-only). */
export function listRulePacks(user: ActingUser): Promise<RulePack[]> {
  return qgJson<RulePack[]>("/api/rule-packs", user);
}

export function getMetrics(user: ActingUser): Promise<QgMetrics> {
  return qgJson<QgMetrics>("/api/metrics", user);
}

/** Pilot success measures for a period (30 or 90 days; null = all time) and optionally one client. */
export function getMeasures(user: ActingUser, days: number | null, client: string | null): Promise<PilotMeasures> {
  const q = new URLSearchParams();
  if (days) q.set("days", String(days));
  if (client) q.set("client", client);
  const s = q.toString();
  return qgJson<PilotMeasures>(`/api/measures${s ? `?${s}` : ""}`, user);
}

/** Delete a job's markup rounds before the job goes; returns the stored file keys the engine knew about. */
export async function deleteJobRounds(jobRef: string, user: ActingUser): Promise<string[]> {
  const out = await qgJson<{ deleted: number; file_keys: string[] }>(
    `/api/jobs/${encodeURIComponent(jobRef)}/rounds`, user, { method: "DELETE" },
  );
  return out.file_keys;
}

/** Engine reachable? Used by pages to show a calm alert instead of an error page. */
export async function qgReachable(): Promise<boolean> {
  try {
    return (await qgCall("/api/health", null, {}, 3000)).ok;
  } catch {
    return false;
  }
}
