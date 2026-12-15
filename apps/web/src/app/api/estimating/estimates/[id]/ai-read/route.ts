import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getJobProject } from "@/lib/designguard";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { estBody, estJson, EST_ID, getEstimate } from "@/lib/est";
import type { EstimateDetail } from "@/lib/estTypes";
import { recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Ask the AI to read one sheet of the job's drawings (uploaded in DesignGuard) for suggested measurements. */
export async function POST(req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "est.edit") || !can(s, "designguard.view")) return err("No access", 403);
  if (!EST_ID.test(params.id)) return err("Estimate not found", 404);
  let body: { file_id?: unknown; page?: unknown };
  try {
    body = await req.json();
  } catch {
    return err("The request body is not valid JSON.", 422);
  }
  const page = Number(body.page);
  if (typeof body.file_id !== "string" || !Number.isInteger(page) || page < 1) return err("Choose a drawing and a page.", 422);
  const user = actingUser(s);
  try {
    const est = await getEstimate(user, params.id);
    if (!est) return err("Estimate not found", 404);
    const project = await getJobProject(est.job_ref, user);
    const file = project?.files.find((f) => f.id === body.file_id);
    if (!file) return err("That drawing is not on this job.", 404);
    if (page > file.pages) return err(`${file.name} has ${file.pages} page${file.pages === 1 ? "" : "s"}.`, 422);
    const out = await estJson<EstimateDetail>(`/api/estimates/${params.id}/ai/read`, user,
      estBody({ file_key: file.key, filename: file.name, page }));
    const path = `estimates/${params.id}/ai/read`;
    const a = namedAction("est", "POST", path);
    if (a) await recordModuleAction(s, "estimating", a, { path, jobRef: est.job_ref });
    return NextResponse.json(out, { status: 202 });
  } catch (e) {
    return engineErr(e);
  }
}
