import "server-only";
import { NextResponse } from "next/server";
import { LONG_MS } from "@/lib/designguard";
import type { ProxyRule } from "@/lib/dgProxy";
import type { ActingUser } from "@/lib/engine";
import type { Permission } from "@/lib/permissions";
import { estCall, estDetail } from "@/lib/est";
import { JOB_REF_RE } from "@/lib/jobRef";

/**
 * Allow-list for the browser-facing AI Estimating proxy (`/api/estimating/<path>` -> engine `/api/<path>`).
 * DesignGuard figures and AI sheet reads have their own routes (they look up the job's drawings), never this proxy.
 */
const ID = "[0-9a-f]{32}";
const E = `estimates/${ID}`;
const L = `rate-libraries/${ID}`;
const P = `rapid/${ID}`;

const rule = (method: string, path: string, perm: Permission, kind: ProxyRule["kind"] = "json"): ProxyRule => ({
  method, pattern: new RegExp(`^${path}$`), perm, kind,
});

export const EST_RULES: ProxyRule[] = [
  rule("GET", "meta", "est.view"),
  rule("GET", "ai/status", "est.view"),
  rule("GET", "estimates", "est.view"),
  rule("POST", "estimates", "est.edit"),
  rule("GET", E, "est.view"),
  rule("PUT", E, "est.edit"),
  rule("DELETE", E, "est.edit"),
  rule("POST", `${E}/approve`, "est.review"),
  rule("POST", `${E}/fork`, "est.edit"),
  rule("POST", `${E}/options`, "est.edit"),
  rule("POST", `${E}/rates/from-library`, "est.edit"),
  rule("GET", `${E}/boq\\.csv`, "est.view", "binary"),
  rule("POST", `${E}/candidates/${ID}/(apply|dismiss)`, "est.edit"),
  rule("GET", "rate-libraries", "est.view"),
  rule("POST", "rate-libraries", "est.edit"),
  rule("GET", L, "est.view"),
  rule("PUT", L, "est.edit"),
  rule("POST", `${L}/review`, "est.review"),
  rule("GET", "rapid", "est.view"),
  rule("POST", "rapid", "est.edit"),
  rule("GET", P, "est.view"),
  rule("PUT", P, "est.edit"),
  rule("DELETE", P, "est.edit"),
  rule("POST", `${P}/handover`, "est.edit"),
  rule("GET", `${P}/export\\.csv`, "est.view", "binary"),
];

/** Only `job_ref` passes through, on the two list paths. */
export function estQuery(enginePath: string, url: string): string {
  if (enginePath !== "/api/estimates" && enginePath !== "/api/rapid") return "";
  const ref = new URL(url).searchParams.get("job_ref");
  return ref && JOB_REF_RE.test(ref) ? `?job_ref=${encodeURIComponent(ref)}` : "";
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Forward one allow-listed call (`body` = the request text, already read). Throws `EngineError` when unreachable. */
export async function estForward(req: Request, body: string, user: ActingUser, enginePath: string, rule: ProxyRule): Promise<Response> {
  const init: RequestInit = { method: rule.method };
  if (BODY_METHODS.has(rule.method) && body) Object.assign(init, { headers: { "Content-Type": "application/json" }, body });
  const res = await estCall(enginePath + estQuery(enginePath, req.url), user, init, rule.kind === "binary" ? LONG_MS : undefined);
  if (!res.ok) return error(await estDetail(res), res.status);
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
