import "server-only";
import { NextResponse } from "next/server";
import { LONG_MS } from "@/lib/designguard";
import type { ProxyRule } from "@/lib/dgProxy";
import type { ActingUser } from "@/lib/engine";
import { JOB_REF_RE } from "@/lib/jobRef";
import { l2hCall, l2hDetail } from "@/lib/l2h";
import type { Permission } from "@/lib/permissions";

/**
 * Allow-list for the browser-facing Land-to-Home proxy (`/api/land-to-home/<path>` -> engine `/api/<path>`).
 * Linking a job and starting a concept estimate have their own routes (they check jobs and AI Estimating), never this proxy.
 */
const ID = "[0-9a-f]{32}";
const A = `assessments/${ID}`;
const C = `catalogues/${ID}`;

const rule = (method: string, path: string, perm: Permission, kind: ProxyRule["kind"] = "json"): ProxyRule => ({
  method, pattern: new RegExp(`^${path}$`), perm, kind,
});

export const L2H_RULES: ProxyRule[] = [
  rule("GET", "meta", "l2h.view"),
  rule("GET", "ai/status", "l2h.view"),
  rule("GET", "catalogues", "l2h.view"),
  rule("POST", "catalogues", "l2h.edit"),
  rule("GET", C, "l2h.view"),
  rule("PUT", C, "l2h.edit"),
  rule("DELETE", C, "l2h.edit"),
  rule("POST", `${C}/review`, "l2h.review"),
  rule("GET", "assessments", "l2h.view"),
  rule("POST", "assessments", "l2h.edit"),
  rule("GET", A, "l2h.view"),
  rule("PUT", A, "l2h.edit"),
  rule("DELETE", A, "l2h.edit"),
  rule("POST", `${A}/(run|plan-review|choose)`, "l2h.edit"),
  rule("POST", `${A}/limits/designguard`, "l2h.edit"),
  rule("POST", `${A}/rates/from-library`, "l2h.edit"),
  rule("PUT", `${A}/consent`, "l2h.edit"),
  rule("POST", `${A}/ai/(explain|stop)`, "l2h.edit"),
  rule("GET", `${A}/concept`, "l2h.view"),
  rule("GET", `${A}/report\\.pdf`, "l2h.view", "binary"),
  rule("GET", `${A}/shortlist\\.csv`, "l2h.view", "binary"),
  rule("POST", "batch", "l2h.edit"),
];

/** Only `job_ref` passes through, on the assessment list. */
export function l2hQuery(enginePath: string, url: string): string {
  if (enginePath !== "/api/assessments") return "";
  const ref = new URL(url).searchParams.get("job_ref");
  return ref && JOB_REF_RE.test(ref) ? `?job_ref=${encodeURIComponent(ref)}` : "";
}

const BODY_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const error = (message: string, status: number) => NextResponse.json({ error: message }, { status });

/** Forward one allow-listed call (`body` = the request text, already read). Throws `EngineError` when unreachable. */
export async function l2hForward(req: Request, body: string, user: ActingUser, enginePath: string, rule: ProxyRule): Promise<Response> {
  const init: RequestInit = { method: rule.method };
  if (BODY_METHODS.has(rule.method) && body) Object.assign(init, { headers: { "Content-Type": "application/json" }, body });
  const slow = rule.kind === "binary" || enginePath === "/api/batch";
  const res = await l2hCall(enginePath + l2hQuery(enginePath, req.url), user, init, slow ? LONG_MS : undefined);
  if (!res.ok) return error(await l2hDetail(res), res.status);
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
