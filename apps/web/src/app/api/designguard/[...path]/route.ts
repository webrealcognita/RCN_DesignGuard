import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { engineErr, err } from "@/lib/dgRoute";
import { forward, GLOBAL_RULES, matchRule } from "@/lib/dgProxy";
import { actingUser } from "@/lib/engine";
import { auditedProxy } from "@/lib/moduleAudit";
import { can } from "@/lib/permissions";

export const dynamic = "force-dynamic";

async function handle(req: Request, { params }: { params: { path: string[] } }): Promise<NextResponse | Response> {
  const rule = matchRule(GLOBAL_RULES, req.method, params.path);
  if (rule === "not_found") return err("Not found", 404);
  if (rule === "method_not_allowed") return err("Method not allowed", 405);
  const s = await getSession();
  if (!s) return err("Sign in required", 401);
  if (!can(s, rule.perm)) return err("No access", 403);
  try {
    const path = params.path.join("/");
    return await auditedProxy(req, s, "designguard", "dgGlobal", path, rule.kind === "json",
      () => forward(req, actingUser(s), `/api/${path}`, rule));
  } catch (e) {
    return engineErr(e);
  }
}

export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
