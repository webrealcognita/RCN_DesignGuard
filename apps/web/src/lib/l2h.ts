import "server-only";
import { EngineError, ENGINE_TIMEOUT } from "@/lib/designguard";
import { encodeActingUser, type ActingUser } from "@/lib/engine";
import type { AssessmentDetail, AssessmentSummary, L2hAiStatus, L2hMeta, RangeDetail, RangeSummary } from "@/lib/l2hTypes";

export const L2H_ID = /^[0-9a-f]{32}$/;

/** Land-to-Home engine client: service token plus the signed-in user. */
export async function l2hCall(path: string, user: ActingUser, init: RequestInit = {}, timeoutMs = 15_000): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("X-Service-Token", process.env.ENGINE_SERVICE_TOKEN ?? "");
  headers.set("X-Acting-User", encodeActingUser(user));
  try {
    return await fetch(`${process.env.LAND_TO_HOME_URL}${path}`, {
      ...init, headers, cache: "no-store", signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const name = (e as { name?: unknown } | null)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new EngineError(ENGINE_TIMEOUT, "Land-to-Home is still working on this. Refresh in a minute.");
    }
    throw new EngineError(503, "Land-to-Home engine not reachable.");
  }
}

/** Engine `{detail}` as a readable message. */
export async function l2hDetail(res: Response): Promise<string> {
  try {
    const d = (await res.json())?.detail;
    if (typeof d === "string") return d;
  } catch {
    /* keep default */
  }
  return `Land-to-Home engine error (${res.status}).`;
}

export async function l2hJson<T>(path: string, user: ActingUser, init: RequestInit = {}): Promise<T> {
  const res = await l2hCall(path, user, init);
  if (!res.ok) throw new EngineError(res.status, await l2hDetail(res));
  return (await res.json()) as T;
}

export const l2hBody = (body: unknown, method = "POST"): RequestInit => ({
  method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

const q = (jobRef?: string) => (jobRef ? `?job_ref=${encodeURIComponent(jobRef)}` : "");

export const listAssessments = (user: ActingUser, jobRef?: string) => l2hJson<AssessmentSummary[]>(`/api/assessments${q(jobRef)}`, user);
export const listRanges = (user: ActingUser) => l2hJson<RangeSummary[]>("/api/catalogues", user);
export const getL2hMeta = (user: ActingUser) => l2hJson<L2hMeta>("/api/meta", user);

async function byId<T>(path: string, id: string, user: ActingUser): Promise<T | null> {
  if (!L2H_ID.test(id)) return null;
  const res = await l2hCall(`${path}/${id}`, user);
  if (res.status === 404) return null;
  if (!res.ok) throw new EngineError(res.status, await l2hDetail(res));
  return (await res.json()) as T;
}

export const getAssessment = (user: ActingUser, id: string) => byId<AssessmentDetail>("/api/assessments", id, user);
export const getRange = (user: ActingUser, id: string) => byId<RangeDetail>("/api/catalogues", id, user);

/** AI status for the screens; null when the engine cannot say (shown as not connected). */
export async function getL2hAiStatus(user: ActingUser): Promise<L2hAiStatus | null> {
  try {
    return await l2hJson<L2hAiStatus>("/api/ai/status", user);
  } catch (e) {
    console.error("Land-to-Home AI status failed", e);
    return null;
  }
}

/** Delete a job's lot assessments before the job goes. */
export async function deleteJobAssessments(jobRef: string, user: ActingUser): Promise<void> {
  await l2hJson(`/api/jobs/${encodeURIComponent(jobRef)}/assessments`, user, { method: "DELETE" });
}
