import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { estBody, estJson } from "@/lib/est";
import type { RapidDetail } from "@/lib/estTypes";
import { l2hBody, l2hJson, L2H_ID } from "@/lib/l2h";
import { recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

type Concept = {
  title: string; client: string; region: string; job_ref: string | null; training: boolean;
  scenario: { name: string; values: Record<string, number | null> }; target: number | null; notes: string[];
};

/**
 * The chosen design as an AI Rapid Estimate concept estimate: one option with the design's floor area and the
 * lot's indicative site costs, the client's budget as the target. The estimator checks and prices it there.
 */
export async function POST(_req: Request, { params }: { params: { id: string } }) {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "l2h.edit") || !can(s, "est.edit")) return err("No access", 403);
  if (!L2H_ID.test(params.id)) return err("Assessment not found", 404);
  const user = actingUser(s);
  try {
    const c = await l2hJson<Concept>(`/api/assessments/${params.id}/concept`, user);
    const p = await estJson<RapidDetail>("/api/rapid", user, estBody({
      title: c.title.slice(0, 150), client: c.client, region: c.region.slice(0, 50), job_ref: c.job_ref, training: c.training,
    }));
    const base = p.doc.scenarios[0]?.values ?? {};
    const scope = [p.doc.scope, ...c.notes].filter(Boolean).join("\n").slice(0, 1000);
    await estJson<RapidDetail>(`/api/rapid/${p.id}`, user, estBody({
      expected_version: p.version,
      doc: { ...p.doc, scope, target: c.target, scenarios: [{ name: c.scenario.name.slice(0, 80), values: { ...base, ...c.scenario.values } }] },
    }, "PUT"));
    await l2hJson(`/api/assessments/${params.id}/handover`, user, l2hBody({ rapid_id: p.id }));
    const path = `assessments/${params.id}/rapid`;
    const a = namedAction("l2h", "POST", path);
    if (a) await recordModuleAction(s, "land_to_home", a, { path, jobRef: c.job_ref ?? undefined });
    return NextResponse.json({ rapid_id: p.id }, { status: 201 });
  } catch (e) {
    return engineErr(e);
  }
}
