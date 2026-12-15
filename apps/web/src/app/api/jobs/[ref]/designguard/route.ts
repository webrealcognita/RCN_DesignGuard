import { NextResponse } from "next/server";
import { getJobProject, saveJobDetails } from "@/lib/designguard";
import { engineErr, err, guard } from "@/lib/dgRoute";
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

const FIELDS = ["council", "estate", "client", "council_other", "estate_other", "client_other", "zone", "density_code", "drafter", "revision", "building_class", "building_type"] as const;

/** Save the editable details. Name, state, address, suburb and lot come from the RDMS job, never the body. */
export async function PUT(req: Request, { params }: { params: { ref: string } }) {
  const g = await guard(params.ref, "designguard.assess");
  if (g instanceof NextResponse) return g;
  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return err("Send the details as JSON.", 400);
  }
  const text = (k: string) => (typeof body[k] === "string" ? (body[k] as string) : "");
  const details = {
    ...(Object.fromEntries(FIELDS.map((k) => [k, text(k)])) as Record<(typeof FIELDS)[number], string>),
    overlays: Array.isArray(body.overlays) ? body.overlays.filter((o): o is string => typeof o === "string") : [],
  };
  try {
    return NextResponse.json({ project: await saveJobDetails(g.job, details, actingUser(g.s)) });
  } catch (e) {
    return engineErr(e);
  }
}
