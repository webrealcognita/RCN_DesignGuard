import { NextResponse } from "next/server";
import { getJobProject, runAssessment } from "@/lib/designguard";
import { engineErr, err, guard } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function POST(_req: Request, { params }: { params: { ref: string } }) {
  const g = await guard(params.ref, "designguard.assess");
  if (g instanceof NextResponse) return g;
  const user = actingUser(g.s);
  try {
    const project = await getJobProject(g.job.jobRef, user);
    if (!project || project.files.length === 0) return err("Upload a drawing first.", 409);
    return NextResponse.json({ results: await runAssessment(project.id, user) });
  } catch (e) {
    return engineErr(e);
  }
}
