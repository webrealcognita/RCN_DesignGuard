import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { engineJson, getJobProject } from "@/lib/designguard";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { EST_ID, getRapid } from "@/lib/est";
import { DG_TO_RAPID, designguardSuggestions, type DgMeasure } from "@/lib/estLinks";
import { recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** DesignGuard's drawing figures for this concept estimate's job, for the estimator to put into the options (nothing is saved here). */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "est.edit") || !can(s, "designguard.view")) return err("No access", 403);
  if (!EST_ID.test(params.id)) return err("Concept estimate not found", 404);
  const user = actingUser(s);
  try {
    const p = await getRapid(user, params.id);
    if (!p) return err("Concept estimate not found", 404);
    if (!p.job_ref) return err("This concept estimate is not linked to a job. Start it from a job to use DesignGuard's figures.", 409);
    const project = await getJobProject(p.job_ref, user);
    if (!project) return err("This job has no drawings in DesignGuard yet. Upload them on the job page first.", 409);
    const measures = await engineJson<Record<string, DgMeasure>>(`/api/projects/${project.id}/measurements`, user);
    const items = designguardSuggestions(measures, DG_TO_RAPID);
    if (!items.length) return err("DesignGuard has no figures for this job that a concept estimate can use yet.", 409);
    const path = `rapid/${params.id}/designguard`;
    const a = namedAction("est", "POST", path);
    if (a) await recordModuleAction(s, "estimating", a, { path, jobRef: p.job_ref });
    return NextResponse.json({ items });
  } catch (e) {
    return engineErr(e);
  }
}
