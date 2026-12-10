import "server-only";
import { engineFetch, type ActingUser } from "@/lib/engine";
import type { DgDetails, DgFile, DgProject, DgResults } from "@/lib/dgTypes";

export type { DgDetails as DgDetailsIn, DgFile, DgProject, DgResults };

export class EngineError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

export const LONG_MS = 120_000;
/** The engine may still finish the work after we stop waiting: callers must not clean up on this status. */
export const ENGINE_TIMEOUT = 504;

const isTimeout = (e: unknown) => {
  const name = (e as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
};

export async function engineCall(path: string, user: ActingUser, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
  try {
    return await engineFetch(path, user, init, timeoutMs);
  } catch (e) {
    if (isTimeout(e)) {
      throw new EngineError(ENGINE_TIMEOUT, "DesignGuard is still reading the drawing. Refresh in a minute.");
    }
    throw new EngineError(503, "DesignGuard engine not reachable.");
  }
}

/** Engine `{detail}` as a readable message: a string, or the first `msg` of a pydantic 422 list. */
export async function engineDetail(res: Response): Promise<string> {
  try {
    const d = (await res.json())?.detail;
    if (typeof d === "string") return d;
    if (Array.isArray(d) && typeof d[0]?.msg === "string") return d[0].msg;
  } catch {
    /* keep default */
  }
  return `DesignGuard engine error (${res.status}).`;
}

async function fail(res: Response): Promise<never> {
  throw new EngineError(res.status, await engineDetail(res));
}

const call = engineCall;

/** JSON call to the engine with the same error mapping as the rest of this module. */
export async function engineJson<T>(path: string, user: ActingUser, init: RequestInit = {}, timeoutMs?: number): Promise<T> {
  const res = await call(path, user, init, timeoutMs);
  if (!res.ok) await fail(res);
  return (await res.json()) as T;
}

const jsonInit = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function getJobProject(jobRef: string, user: ActingUser): Promise<DgProject | null> {
  const res = await call(`/api/jobs/${encodeURIComponent(jobRef)}/project`, user);
  if (res.status === 404) return null;
  if (!res.ok) await fail(res);
  return (await res.json()) as DgProject;
}

/** The RDMS job fields DesignGuard mirrors; they are read-only on the DesignGuard side. */
export type JobLike = { jobRef: string; title: string; state: string; address: string; suburb: string; lot: string | null };

export async function ensureJobProject(
  job: JobLike,
  user: ActingUser,
): Promise<DgProject> {
  const existing = await getJobProject(job.jobRef, user);
  if (existing) return existing;
  const res = await call(
    "/api/projects",
    user,
    jsonInit({
      job_ref: job.jobRef, name: job.title, state: job.state,
      address: job.address, suburb: job.suburb, lot: job.lot ?? "",
    }),
  );
  if (res.status === 409) {
    const again = await getJobProject(job.jobRef, user);
    if (again) return again;
  }
  if (!res.ok) await fail(res);
  return (await res.json()) as DgProject;
}

export async function addStoredDrawing(
  projectId: string,
  fileId: string,
  key: string,
  name: string,
  user: ActingUser,
): Promise<DgFile> {
  const res = await call(
    `/api/projects/${encodeURIComponent(projectId)}/stored-files`,
    user,
    jsonInit({ file_id: fileId, key, name }),
    LONG_MS,
  );
  if (!res.ok) await fail(res);
  return (await res.json()) as DgFile;
}

export async function deleteProject(projectId: string, user: ActingUser): Promise<void> {
  const res = await call(`/api/projects/${encodeURIComponent(projectId)}`, user, { method: "DELETE" });
  if (!res.ok && res.status !== 404) await fail(res);
}

export async function runAssessment(projectId: string, user: ActingUser): Promise<DgResults> {
  const res = await call(`/api/projects/${encodeURIComponent(projectId)}/assess`, user, { method: "POST" }, LONG_MS);
  if (!res.ok) await fail(res);
  return (await res.json()) as DgResults;
}

/** Save the editable project details. Name, state, address, suburb and lot always come from the RDMS job. */
export async function saveJobDetails(job: JobLike, details: DgDetails, user: ActingUser): Promise<DgProject> {
  const project = await ensureJobProject(job, user);
  const { council, estate, client, zone, overlays, density_code, drafter, revision, building_class, building_type } = details;
  return engineJson<DgProject>(`/api/projects/${encodeURIComponent(project.id)}`, user, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name: job.title, state: job.state, address: job.address, suburb: job.suburb, lot: job.lot ?? "",
      council, estate, client, zone, overlays, density_code, drafter, revision, building_class, building_type,
    }),
  });
}
