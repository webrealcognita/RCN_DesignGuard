import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { engineErr, err } from "@/lib/dgRoute";
import { actingUser } from "@/lib/engine";
import { intelJson } from "@/lib/intel";
import { recordModuleAction } from "@/lib/moduleAudit";
import { namedAction } from "@/lib/moduleActions";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Collect from every module now (in the background in the engine). Changes nothing in the modules. */
export async function POST() {
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, "intel.sync")) return err("No access", 403);
  try {
    const out = await intelJson<{ started: boolean; syncing: boolean }>("/api/sync", actingUser(s), { method: "POST" });
    const a = namedAction("intel", "POST", "sync");
    if (a && out.started) await recordModuleAction(s, "intelligence", a, { path: "intelligence/sync" });
    return NextResponse.json(out, { status: 202 });
  } catch (e) {
    return engineErr(e);
  }
}
