import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { engineJson, getJobProject } from "@/lib/designguard";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { estBody, estJson, EST_ID, getEstimate } from "@/lib/est";
import { designguardSuggestions, type DgMeasure } from "@/lib/estLinks";
import type { EstimateDetail } from "@/lib/estTypes";
import { recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Offer DesignGuard's drawing figures for this job as suggested measurements (the estimator checks each). */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "est.edit") || !can(s, "designguard.view")) return err("No access", 403);
  if (!EST_ID.test(params.id)) return err("Estimate not found", 404);
  const user = actingUser(s);
  try {
    const est = await getEstimate(user, params.id);
    if (!est) return err("Estimate not found", 404);
    const project = await getJobProject(est.job_ref, user);
    if (!project) return err("This job has no drawings in DesignGuard yet. Upload them on the job page first.", 409);
    const measures = await engineJson<Record<string, DgMeasure>>(`/api/projects/${project.id}/measurements`, user);
    const items = designguardSuggestions(measures);
    if (!items.length) return err("DesignGuard has no figures for this job that an estimate can use yet.", 409);
    const out = await estJson<EstimateDetail>(`/api/estimates/${params.id}/candidates`, user,
      estBody({ origin: "DESIGNGUARD", items }));
    const path = `estimates/${params.id}/candidates`;
    const a = namedAction("est", "POST", path);
    if (a) await recordModuleAction(s, "estimating", a, { path, jobRef: est.job_ref });
    return NextResponse.json(out);
  } catch (e) {
    return engineErr(e);
  }
}
