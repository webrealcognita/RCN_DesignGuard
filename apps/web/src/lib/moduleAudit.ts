import "server-only";
import { db } from "@/lib/db";
import { decisionIn, namedAction, type ActionTable, type ModuleAction, type ModuleName } from "@/lib/moduleActions";

/**
 * Shared audit across modules: the web server is the one door to every engine, so it writes each named
 * engine action (approvals, decisions, rule changes, AI requests) to `core.audit_log`, next to sign-ins and
 * jobs. Job actions that matter outside the module also go to `core.events` for RDMS to read.
 */

/** `job_ref` of an engine's JSON response (Quality Gate rounds carry it). */
export async function jobRefOf(res: Response): Promise<string | undefined> {
  if (!(res.headers.get("content-type") ?? "").includes("json")) return undefined;
  try {
    const ref = (await res.clone().json())?.job_ref;
    return typeof ref === "string" && ref ? ref.slice(0, 40) : undefined;
  } catch {
    return undefined;
  }
}

export type Actor = { userId: string; name: string };

/**
 * Record one finished engine action. Never throws: the action already happened in the engine, so a failed
 * audit write is logged and the user's answer still goes back.
 */
export async function recordModuleAction(
  actor: Actor, module: ModuleName, a: ModuleAction, o: { path: string; jobRef?: string; decision?: string },
): Promise<void> {
  const detail = { module, path: o.path, ...(o.decision ? { decision: o.decision } : {}) };
  try {
    await db.auditLog.create({ data: { action: a.action, userId: actor.userId, jobRef: o.jobRef, detail } });
    if (a.event && o.jobRef) {
      await db.event.create({ data: { type: a.action, jobRef: o.jobRef, payload: { ...detail, by: actor.name } } });
    }
  } catch (e) {
    console.error("audit write failed", a.action, e instanceof Error ? e.message : e);
  }
}

/**
 * Audit one proxied engine call: `proxy` forwards it (and consumes the request body, so the decision is read
 * first, from JSON calls only). Recorded only when the engine answered 2xx and the path names an action.
 */
export async function auditedProxy(
  req: Request, actor: Actor, module: ModuleName, table: ActionTable, path: string, jsonBody: boolean,
  proxy: () => Promise<Response>, jobRef?: string,
): Promise<Response> {
  const a = namedAction(table, req.method, path);
  let decision: string | undefined;
  if (a && jsonBody) {
    try { decision = decisionIn(await req.clone().json()); } catch { /* empty or not JSON */ }
  }
  const res = await proxy();
  if (a && res.ok) await recordModuleAction(actor, module, a, { path, jobRef: jobRef ?? (await jobRefOf(res)), decision });
  return res;
}
