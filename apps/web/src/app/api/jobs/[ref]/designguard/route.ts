import { NextResponse } from "next/server";
import { getJobProject } from "@/lib/designguard";
import { engineErr, guard } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { ref: string } }) {
  const g = await guard(params.ref, "designguard.view");
  if (g instanceof NextResponse) return g;
  try {
    return NextResponse.json({ project: await getJobProject(g.job.jobRef, actingUser(g.s)) });
  } catch (e) {
    return engineErr(e);
  }
}
