import "server-only";
import { EngineError, ENGINE_TIMEOUT } from "@/lib/designguard";
import { encodeActingUser, type ActingUser } from "@/lib/engine";
import type {
  EstAiStatus, EstimateDetail, EstimateSummary, EstMetaInfo, RapidDetail, RapidSummary, RateLibrary,
} from "@/lib/estTypes";

export const EST_ID = /^[0-9a-f]{32}$/;

/** AI Estimating engine client: service token plus the signed-in user. */
export async function estCall(path: string, user: ActingUser, init: RequestInit = {}, timeoutMs = 10_000): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Service-Token", process.env.ENGINE_SERVICE_TOKEN ?? "");
  headers.set("X-Acting-User", encodeActingUser(user));
  try {
    return await fetch(`${process.env.ESTIMATING_URL}${path}`, {
      ...init, headers, cache: "no-store", signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new EngineError(ENGINE_TIMEOUT, "AI Estimating is still working on this. Refresh in a minute.");
    }
    throw new EngineError(503, "AI Estimating engine not reachable.");
  }
}

/** Engine `{detail}` as a readable message. */
export async function estDetail(res: Response): Promise<string> {
  try {
    const d = (await res.json())?.detail;
    if (typeof d === "string") return d;
  } catch {
    /* keep default */
  }
  return `AI Estimating engine error (${res.status}).`;
}

export async function estJson<T>(path: string, user: ActingUser, init: RequestInit = {}): Promise<T> {
  const res = await estCall(path, user, init);
  if (!res.ok) throw new EngineError(res.status, await estDetail(res));
  return (await res.json()) as T;
}

export const estBody = (body: unknown, method = "POST"): RequestInit => ({
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

const q = (jobRef?: string) => (jobRef ? `?job_ref=${encodeURIComponent(jobRef)}` : "");

export const listEstimates = (user: ActingUser, jobRef?: string) => estJson<EstimateSummary[]>(`/api/estimates${q(jobRef)}`, user);
export const listRapid = (user: ActingUser, jobRef?: string) => estJson<RapidSummary[]>(`/api/rapid${q(jobRef)}`, user);
export const listLibraries = (user: ActingUser) => estJson<RateLibrary[]>("/api/rate-libraries", user);
export const getMetaInfo = (user: ActingUser) => estJson<EstMetaInfo>("/api/meta", user);

async function byId<T>(path: string, id: string, user: ActingUser): Promise<T | null> {
  if (!EST_ID.test(id)) return null;
  const res = await estCall(`${path}/${id}`, user);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineError(res.status, await estDetail(res));
  return (await res.json()) as T;
}

export const getEstimate = (user: ActingUser, id: string) => byId<EstimateDetail>("/api/estimates", id, user);
export const getRapid = (user: ActingUser, id: string) => byId<RapidDetail>("/api/rapid", id, user);
export const getLibrary = (user: ActingUser, id: string) => byId<RateLibrary>("/api/rate-libraries", id, user);

/** AI status for the screens; null when the engine cannot say (shown as not connected). */
export async function getEstAiStatus(user: ActingUser): Promise<EstAiStatus | null> {
  try {
    return await estJson<EstAiStatus>("/api/ai/status", user);
  } catch (e) {
    console.error("AI Estimating AI status failed", e);
    return null;
  }
}

/** Delete a job's estimates and concept estimates before the job goes. */
export async function deleteJobEstimates(jobRef: string, user: ActingUser): Promise<void> {
  await estJson(`/api/jobs/${encodeURIComponent(jobRef)}/estimating`, user, { method: "DELETE" });
}
