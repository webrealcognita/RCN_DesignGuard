import "server-only";
import { NextResponse } from "next/server";
import { getSession, type Session } from "@/lib/auth/session";
import { EngineError } from "@/lib/designguard";
import { getJob, type JobDetail } from "@/lib/jobs";
import { jobRefFromParam } from "@/lib/jobRef";
import { can, type Permission } from "@/lib/permissions";

export const err = (error: string, status: number) => NextResponse.json({ error }, { status });

export function engineErr(e: unknown): NextResponse {
  if (e instanceof EngineError) return err(e.message, e.status);
  throw e;
}

/** Session, permission, then job lookup, in that order; never reaches the engine on failure. */
export async function guard(
  refParam: string,
  perm: Permission,
): Promise<{ s: Session; job: JobDetail } | NextResponse> {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, perm) || !can(s, "jobs.view")) return err("No access", 403);
  const ref = jobRefFromParam(refParam);
  const job = ref ? await getJob(ref) : null;
  if (!job) return err("No job with that reference.", 404);
  return { s, job };
}
