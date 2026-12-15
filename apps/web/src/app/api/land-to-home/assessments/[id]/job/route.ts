import { NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSession, type Session } from "@/lib/auth/session";
import { createJob } from "@/lib/createJob";
import { db } from "@/lib/db";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { JOB_REF_RE } from "@/lib/jobRef";
import { getAssessment, l2hBody, l2hJson, L2H_ID } from "@/lib/l2h";
import type { AssessmentDetail } from "@/lib/l2hTypes";
import { recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { validateNewJob } from "@/lib/newJob";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

async function link(s: Session, id: string, jobRef: string, method: "POST" | "PUT"): Promise<NextResponse> {
  const out = await l2hJson<AssessmentDetail>(`/api/assessments/${id}/job`, actingUser(s), l2hBody({ job_ref: jobRef }, "PUT"));
  const path = `assessments/${id}/job`;
  const a = namedAction("l2h", method, path);
  if (a) await recordModuleAction(s, "land_to_home", a, { path, jobRef });
  return NextResponse.json(out, { status: method === "POST" ? 201 : 200 });
}

/** Turn a lot assessment into a job (the lot's address is the job's): creates the job, then links the assessment. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "l2h.edit") || !can(s, "jobs.create")) return err("No access", 403);
  if (!L2H_ID.test(params.id)) return err("Assessment not found", 404);
  try {
    const a = await getAssessment(actingUser(s), params.id);
    if (!a) return err("Assessment not found", 404);
    if (a.training) return err("A training example cannot be linked to a job.", 409);
    if (a.job_ref) return err(`This assessment already belongs to job ${a.job_ref}.`, 409);
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    const v = validateNewJob({ ...(body ?? {}), jobRef: null, title: String(body?.title ?? "").trim() || a.title.slice(0, 120) });
    if (!v.ok) return err(v.error, 400);
    const made = await createJob(v.value);
    if (!made.ok) return err(`Job number ${made.taken} is already in use.`, 409);
    await audit("job.create", { userId: s.userId, jobRef: made.jobRef });
    return await link(s, params.id, made.jobRef, "POST");
  } catch (e) {
    return engineErr(e);
  }
}

/** Link a lot assessment to a job that already exists. */
export async function PUT(req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "l2h.edit") || !can(s, "jobs.view")) return err("No access", 403);
  if (!L2H_ID.test(params.id)) return err("Assessment not found", 404);
  const ref = ((await req.json().catch(() => null)) as { job_ref?: unknown } | null)?.job_ref;
  if (typeof ref !== "string" || !JOB_REF_RE.test(ref)) return err("Job: use a job number like A1-0001-26.", 422);
  if (!(await db.job.findUnique({ where: { jobRef: ref }, select: { id: true } }))) return err("Job not found", 404);
  try {
    return await link(s, params.id, ref, "PUT");
  } catch (e) {
    return engineErr(e);
  }
}
