import "server-only";
import { NextResponse } from "next/server";
import { LONG_MS } from "@/lib/designguard";
import type { ProxyRule } from "@/lib/dgProxy";
import type { ActingUser } from "@/lib/engine";
import type { Permission } from "@/lib/permissions";
import { qgCall, qgDetail } from "@/lib/qg";

/**
 * Allow-list for the browser-facing Quality Gate proxy (`/api/quality-gate/<path>` -> engine `/api/<path>`).
 * `perm` is the coarse web check; the engine applies the fine rules (visibility, status, independence).
 * New rounds and revised drawings are uploads: they go through their own routes (intake, revisions), never this proxy.
 */
const ID = "[0-9a-f]{32}";
const R = `rounds/${ID}`;

const rule = (method: string, path: string, perm: Permission, kind: ProxyRule["kind"] = "json"): ProxyRule => ({
  method, pattern: new RegExp(`^${path}$`), perm, kind,
});

export const QG_RULES: ProxyRule[] = [
  rule("GET", "rounds", "qg.view"),
  rule("GET", "metrics", "qg.view"),
  rule("GET", R, "qg.view"),
  rule("GET", "ai/status", "qg.view"),
  rule("POST", `${R}/ai/read`, "qg.intake"),
  rule("POST", `${R}/ai/(check|stop|plan)`, "qg.view"),
  rule("POST", `${R}/ai/handover`, "qg.lead"),
  rule("POST", `${R}/suggestions/${ID}/(add|dismiss)`, "qg.intake"),
  rule("POST", `${R}/scan`, "qg.intake"),
  rule("POST", `${R}/tasks`, "qg.intake"),
  rule("PATCH", `${R}/tasks/${ID}`, "qg.view"),
  rule("DELETE", `${R}/tasks/${ID}`, "qg.intake"),
  rule("POST", `${R}/tasks/${ID}/clock/(start|stop)`, "qg.draft"),
  rule("POST", `${R}/request-approval`, "qg.intake"),
  rule("POST", `${R}/start`, "qg.draft"),
  rule("POST", `${R}/verify`, "qg.draft"),
  rule("POST", `${R}/lead-decision`, "qg.lead"),
  rule("POST", `${R}/qa-decision`, "qg.signoff"),
  rule("POST", `${R}/notify-client`, "qg.view"),
  rule("POST", `${R}/notifications/${ID}/sent`, "qg.view"),
  rule("GET", `${R}/documents/${ID}`, "qg.view", "binary"),
  rule("GET", `${R}/report\\.(csv|pdf)`, "qg.view", "binary"),
  rule("GET", "rdms/export\\.csv", "qg.lead", "binary"),
  rule("GET", "rdms/status", "qg.view"),
  rule("POST", "rdms/retry", "qg.lead"),
  rule("GET", "accuracy/runs", "qg.view"),
  rule("POST", "accuracy/runs", "qg.accuracy.run"),
  rule("GET", `accuracy/runs/${ID}`, "qg.view"),
  rule("POST", `accuracy/runs/${ID}/stop`, "qg.accuracy.run"),
  rule("GET", "kb", "qg.view"),
  rule("POST", "kb", "qg.kb.edit"),
  rule("GET", `kb/${ID}`, "qg.view"),
  rule("PUT", `kb/${ID}`, "qg.kb.edit"),
  rule("POST", `kb/${ID}/(review|retire)`, "qg.kb.review"),
  rule("GET", `kb/${ID}/history`, "qg.view"),
  rule("POST", `${R}/kb-from-check`, "qg.kb.edit"),
  rule("GET", "rule-packs", "qg.view"),
  rule("GET", "measures", "qg.view"),
  rule("PUT", "measures/targets/[a-z_]{3,40}", "qg.lead"),
];

const KB_KINDS = new Set(["CLIENT_STANDARD", "REGIONAL_REQUIREMENT", "INTERNAL_PROCEDURE", "HISTORICAL_ERROR"]);
const KB_STATES = new Set(["DRAFT", "REVIEWED", "OVERDUE", "RETIRED"]);

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Query parameters passed through to the engine; everything else is dropped. */
export function engineQuery(enginePath: string, url: string): string {
  if (enginePath !== "/api/rounds" && enginePath !== "/api/kb" && enginePath !== "/api/measures") return "";
  const q = new URL(url).searchParams;
  const out = new URLSearchParams();
  const status = q.get("status");
  if (enginePath === "/api/measures") {
    const days = q.get("days");
    const client = q.get("client")?.trim();
    if (days === "30" || days === "90") out.set("days", days);
    if (client && client.length <= 150) out.set("client", client);
  } else if (enginePath === "/api/kb") {
    const kind = q.get("kind");
    const client = q.get("client")?.trim();
    if (kind && KB_KINDS.has(kind)) out.set("kind", kind);
    if (client && client.length <= 150) out.set("client", client);
    if (status && KB_STATES.has(status)) out.set("status", status);
  } else {
    const ref = q.get("job_ref");
    if (ref && /^[A-Z]\d-\d{4}-\d{2}(-(AV|CT|C)\d+)?$/.test(ref)) out.set("job_ref", ref);
    if (status && /^[A-Z_]{4,30}$/.test(status)) out.set("status", status);
  }
  const s = out.toString();
  return s ? `?${s}` : "";
}

/** Forward one allow-listed call. Throws `EngineError` (503/504) when the engine is unreachable or slow. */
export async function qgForward(req: Request, user: ActingUser, enginePath: string, rule: ProxyRule): Promise<Response> {
  const init: RequestInit = { method: rule.method };
  if (BODY_METHODS.has(rule.method)) {
    const text = await req.text();
    if (text) Object.assign(init, { headers: { "Content-Type": "application/json" }, body: text });
  }
  // An RDMS retry sends up to 100 entries, each with its own 10 s limit on the engine. Starting an accuracy run may
  // wait up to 10 s for the AI gateway's status.
  const long = rule.kind === "binary" || /\/(scan|verify)$/.test(enginePath) || enginePath === "/api/rdms/retry"
    || (rule.method === "POST" && enginePath === "/api/accuracy/runs");
  const res = await qgCall(enginePath + engineQuery(enginePath, req.url), user, init, long ? LONG_MS : undefined);
  if (!res.ok) return error(await qgDetail(res), res.status);
  if (rule.kind === "binary") {
    const headers = new Headers();
    for (const h of ["content-type", "content-disposition"]) {
      const v = res.headers.get(h);
      if (v) headers.set(h, v);
    }
    headers.set("Cache-Control", "no-store");
    return new Response(res.body, { status: res.status, headers });
  }
  return NextResponse.json(await res.json(), { status: res.status });
}
