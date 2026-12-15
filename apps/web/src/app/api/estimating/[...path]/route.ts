import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { engineErr, err } from "@/lib/dgRoute";
import { matchRule } from "@/lib/dgProxy";
import { actingUser } from "@/lib/engine";
import { estForward, EST_RULES } from "@/lib/estProxy";
import { JOB_REF_RE } from "@/lib/jobRef";
import { jobRefOf, recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** New estimates and concept estimates name a job: it must exist here (the engine knows no jobs). */
async function jobProblem(path: string, method: string, body: string): Promise<NextResponse | null> {
  if (method !== "POST" || (path !== "estimates" && path !== "rapid")) return null;
  let ref: unknown;
  try {
    ref = JSON.parse(body || "{}")?.job_ref;
  } catch {
    return err("The request body is not valid JSON.", 422);
  }
  if (path === "rapid" && (ref === undefined || ref === null || ref === "")) return null;
  if (typeof ref !== "string" || !JOB_REF_RE.test(ref)) return err("Job: use a job number like A1-0001-26.", 422);
  return (await db.job.findUnique({ where: { jobRef: ref }, select: { id: true } })) ? null : err("Job not found", 404);
}

async function handle(req: Request, { params }: { params: { path: string[] } }): Promise<NextResponse | Response> {
  const rule = matchRule(EST_RULES, req.method, params.path);
  if (rule === "not_found") return err("Not found", 404);
  if (rule === "method_not_allowed") return err("Method not allowed", 405);
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "est.view") || !can(s, rule.perm)) return err("No access", 403);
  const path = params.path.join("/");
  const body = rule.method === "GET" ? "" : await req.text();
  const problem = await jobProblem(path, rule.method, body);
  if (problem) return problem;
  try {
    const res = await estForward(req, body, actingUser(s), `/api/${path}`, rule);
    const a = namedAction("est", req.method, path);
    if (a && res.ok) await recordModuleAction(s, "estimating", a, { path, jobRef: await jobRefOf(res) });
    return res;
  } catch (e) {
    return engineErr(e);
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
