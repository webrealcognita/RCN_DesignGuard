import "server-only";
import { engineFetch, type ActingUser } from "@/lib/engine";

export type DgFile = { id: string; name: string; type: string; pages: number; warnings: string[] };
export type DgResults = { outcome: string; outcome_text: string; summary: Record<string, number> };
export type DgProject = { id: string; job_ref: string; files: DgFile[]; results: DgResults | null };

export class EngineError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "EngineError";
  }
}

const LONG_MS = 120_000;
/** The engine may still finish the work after we stop waiting: callers must not clean up on this status. */
export const ENGINE_TIMEOUT = 504;

const isTimeout = (e: unknown) => {
  const name = (e as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
};

async function call(path: string, user: ActingUser, init: RequestInit = {}, timeoutMs?: number): Promise<Response> {
  try {
    return await engineFetch(path, user, init, timeoutMs);
  } catch (e) {
    if (isTimeout(e)) {
      throw new EngineError(ENGINE_TIMEOUT, "DesignGuard is still reading the drawing. Refresh in a minute.");
    }
    throw new EngineError(503, "DesignGuard engine not reachable.");
  }
}

async function fail(res: Response): Promise<never> {
  let detail = `DesignGuard engine error (${res.status}).`;
  try {
    const body = await res.json();
    if (typeof body?.detail === "string") detail = body.detail;
  } catch {
    /* keep default */
  }
  throw new EngineError(res.status, detail);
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

export async function ensureJobProject(
  job: { jobRef: string; title: string; state: string; address: string; suburb: string; lot: string | null },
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

export async function runAssessment(projectId: string, user: ActingUser): Promise<DgResults> {
  const res = await call(`/api/projects/${encodeURIComponent(projectId)}/assess`, user, { method: "POST" }, LONG_MS);
  if (!res.ok) await fail(res);
  return (await res.json()) as DgResults;
}
