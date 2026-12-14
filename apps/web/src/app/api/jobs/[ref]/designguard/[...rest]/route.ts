import { NextResponse } from "next/server";
import { getJobProject } from "@/lib/designguard";
import { engineErr, err, guard } from "@/lib/dgRoute";
import { forward, JOB_RULES, matchRule } from "@/lib/dgProxy";
import { actingUser } from "@/lib/engine";
import { auditedProxy } from "@/lib/moduleAudit";

export const dynamic = "force-dynamic";

type Ctx = { params: { ref: string; rest: string[] } };

async function handle(req: Request, { params }: Ctx) {
  const rule = matchRule(JOB_RULES, req.method, params.rest);
  if (rule === "not_found") return err("Not found", 404);
  if (rule === "method_not_allowed") return err("Method not allowed", 405);
  const g = await guard(params.ref, rule.perm);
  if (g instanceof NextResponse) return g;
  try {
    const user = actingUser(g.s);
    const project = await getJobProject(g.job.jobRef, user);
    if (!project) return err("No DesignGuard project for this job yet.", 404);
    const path = params.rest.join("/");
    return await auditedProxy(req, g.s, "designguard", "dgJob", path, rule.kind === "json",
      () => forward(req, user, `/api/projects/${project.id}/${path}`, rule), g.job.jobRef);
  } catch (e) {
    return engineErr(e);
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as DELETE };
